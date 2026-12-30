import { createGitHub, GitHubError } from './github.js';
import { attendance, freshness } from './rules/attendance.js';
import { daysIn, WEEKDAYS } from './rules/calendar.js';
import { describeChanges } from './rules/changes.js';
import { monthKey, nextMonth, parseYearMonth, singaporeDate } from './rules/clock.js';
import { formatDateOption, formatMonthLabel } from './rules/format.js';
import { coversYear, holidaysInMonth, selectableMonths } from './rules/holidays.js';
import { buildGroupPolls, weekdayName } from './rules/polls.js';
import {
  deliveryProgress,
  isSettled,
  nextSend,
  saveNotice,
  sendBlockedBy,
} from './rules/schedule.js';
import {
  ALIAS,
  defaultGroup,
  MAX_HOLIDAY_SLOTS,
  MAX_MONTHLY_SLOTS,
  MAX_WEEKLY_SLOTS,
  settingsProblems,
} from './rules/settings.js';

/** @typedef {import('./rules/settings.js').Settings} Settings */
/** @typedef {import('./rules/settings.js').GroupSettings} GroupSettings */
/** @typedef {import('./rules/schedule.js').GroupRecord} GroupRecord */

const TOKEN_KEY = 'tt-poll-token';
const CHECK_EVERY_MS = 10_000;
const CHECK_FOR_MS = 5 * 60_000;

const today = () => singaporeDate(new Date());
const clone = (/** @type {Settings} */ settings) =>
  /** @type {Settings} */ (structuredClone(settings));
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) =>
  JSON.stringify(a) === JSON.stringify(b);
const monthLabel = (/** @type {string} */ month) => {
  const { year, month: number } = parseYearMonth(month);
  return formatMonthLabel(year, number);
};
const messageOf = (/** @type {unknown} */ error) =>
  error instanceof Error ? error.message : 'Something went wrong. Reload the page.';
const reasonOf = (/** @type {unknown} */ error) =>
  error instanceof GitHubError ? error.reason : 'failed';

// ---------------------------------------------------------------- page helpers

/**
 * @template {HTMLElement} [T=HTMLElement]
 * @param {string} id
 * @returns {T}
 */
const $ = (id) => /** @type {T} */ (document.getElementById(id));
const button = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ ($(id));
const input = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ ($(id));
const dialog = (/** @type {string} */ id) => /** @type {HTMLDialogElement} */ ($(id));

/**
 * Build an element. Children are only ever added as text or elements, so
 * nothing typed into a setting or a Telegram name can become markup. (005 R34)
 *
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, unknown>} [props] `on…` keys are listeners
 * @param {...(Node | string)} children
 * @returns {HTMLElementTagNameMap[K]}
 */
function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'function') {
      element.addEventListener(key.slice(2), /** @type {EventListener} */ (value));
    } else if (typeof value === 'boolean' && !key.startsWith('aria-')) {
      element.toggleAttribute(key, value);
    } else {
      element.setAttribute(key, String(value));
    }
  }
  element.append(...children);
  return element;
}

/**
 * Put the keyboard back where it was after a part of the page is rebuilt.
 * @param {string} id
 * @param {string} selector
 */
function focusIn(id, selector) {
  /** @type {HTMLElement | null} */ ($(id).querySelector(selector))?.focus();
}

// ----------------------------------------------------------------------- state

const readToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
};

let token = readToken();
const github = createGitHub({
  fetchImpl: (...request) => fetch(...request),
  getToken: () => token,
});

const state = {
  /** What is on GitHub. */
  saved: /** @type {Settings} */ ({}),
  sha: '',
  /** What is on screen. */
  draft: /** @type {Settings} */ ({}),
  record: /** @type {Record<string, Record<string, GroupRecord>>} */ ({}),
  registrations: /** @type {import('../src/registrations.ts').Registrations} */ ({}),
  holidays: /** @type {import('./rules/holidays.js').HolidayRow[]} */ ([]),
  /** Votes are held in memory only. (006 R15) */
  votes: /** @type {import('../src/votes.ts').VoteStore | null} */ (null),
  votesProblem: '',
  tokenRejected: false,
  alias: '',
  attendanceMonth: today().slice(0, 7),
  day: '',
  planMonth: '',
  sending: false,
  sendMessage: /** @type {(string | Node)[]} */ ([]),
};

const group = () => /** @type {GroupSettings} */ (state.draft[state.alias]);
const hasChanges = () => !same(state.saved, state.draft);

// --------------------------------------------------------------------- loading

async function loadVotes() {
  state.votes = null;
  state.votesProblem = '';
  state.tokenRejected = false;
  if (token === '') return;
  try {
    state.votes = await github.readVotes();
  } catch (error) {
    state.tokenRejected = reasonOf(error) === 'token';
    state.votesProblem =
      reasonOf(error) === 'missing' || reasonOf(error) === 'forbidden'
        ? 'Your token cannot read the votes. Give it access to the tt-poll-votes repository.'
        : messageOf(error);
  }
}

async function readAll() {
  const [{ settings, sha }, record, registrations, { holidays }] = await Promise.all([
    github.readSettings(),
    github.readDeliveries(),
    github.readRegistrations(),
    github.readHolidays(),
    loadVotes(),
  ]);
  const problems = settingsProblems(settings);
  if (problems.length > 0) {
    throw new Error(`The settings file on GitHub needs fixing first. ${problems.join('. ')}.`);
  }
  Object.assign(state, { sha, record, registrations, holidays });
  state.saved = /** @type {Settings} */ (settings);
  state.draft = clone(state.saved);
}

/** Load everything, dropping back to the public view if the token is refused. */
async function load() {
  $('banner').hidden = true;
  try {
    await readAll();
  } catch (error) {
    if (reasonOf(error) !== 'token' || token === '') {
      showBanner(messageOf(error), 'Try again', load);
      return;
    }
    token = '';
    await load();
    showBanner(messageOf(error), 'Replace token', openTokenDialog);
    return;
  }
  if (!state.draft[state.alias]) state.alias = Object.keys(state.draft)[0] ?? '';
  if (!state.planMonth) state.planMonth = upcomingMonth();
  $('main').hidden = false;
  renderAll();
}

const upcomingMonth = () => monthKey(nextMonth(parseYearMonth(today().slice(0, 7))));

/**
 * @param {string} message
 * @param {string} label
 * @param {() => void} action
 */
function showBanner(message, label, action) {
  $('banner').replaceChildren(
    `${message} `,
    h('button', { type: 'button', onclick: action }, label),
  );
  $('banner').hidden = false;
}

// ------------------------------------------------------------------- rendering

function renderAll() {
  button('token-button').textContent = token ? 'GitHub token' : 'Add GitHub token';
  renderGroups();
  const chosen = Boolean(state.alias);
  for (const section of document.querySelectorAll('main > section, .plan')) {
    section.toggleAttribute('hidden', !chosen);
  }
  if (chosen) {
    state.day = '';
    renderAttendance();
    renderSettings();
  }
  refresh();
}

/** Everything that follows from the draft, without touching the form in use. */
function refresh() {
  renderSummary();
  if (state.alias) renderPolls();
  renderSaveBar();
}

function renderGroups() {
  $('groups').replaceChildren(
    ...Object.keys(state.draft).map((alias) =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': alias === state.alias,
          onclick: () => {
            state.alias = alias;
            if (!state.sending) state.sendMessage = [];
            renderAll();
            focusIn('groups', '[aria-pressed="true"]');
          },
        },
        alias,
      ),
    ),
  );
}

function renderSummary() {
  const { alias, saved, record } = state;
  if (!alias) {
    $('summary').textContent = 'No groups yet. Add one to start.';
    return;
  }
  const settings = saved[alias];
  if (!settings) {
    $('summary').textContent = `${alias} is new. Save it to start sending polls.`;
    return;
  }
  // The daily job works from what is saved, not from what is on screen.
  const { due, date, month } = nextSend({ today: today(), record, alias, group: settings });
  const label = formatMonthLabel(month.year, month.month);
  $('summary').textContent = due
    ? `${label} polls go out on the next daily run.`
    : `${label} polls go out on ${formatDateOption(date)}.`;
}

// -- attendance

function renderAttendance() {
  const { registrations, votes, alias, attendanceMonth: month } = state;
  $('attendance-month').textContent = monthLabel(month);
  $('attendance-notes').replaceChildren();

  const explain = (/** @type {string} */ text, /** @type {Node[]} */ ...more) => {
    $('calendar').replaceChildren(h('p', {}, text), ...more);
    $('day').replaceChildren();
  };
  if (token === '') {
    explain(
      'Add your GitHub token to see who can come. Votes are private, so they are not shown without it.',
      h(
        'button',
        { type: 'button', class: 'inline-action', onclick: openTokenDialog },
        'Add GitHub token',
      ),
    );
    return;
  }
  if (!votes) {
    explain(
      state.votesProblem,
      h(
        'button',
        { type: 'button', class: 'inline-action', onclick: openTokenDialog },
        'Change token',
      ),
    );
    return;
  }

  const view = attendance({ registrations, store: votes, alias, month });
  if (!view.registered) {
    explain(
      `No votes are recorded for ${monthLabel(month)}. Votes are kept for polls sent from 30 December 2026 on.`,
    );
    return;
  }

  const dates = Object.keys(view.days).sort();
  if (!view.days[state.day]) {
    state.day = dates.find((date) => date >= today()) ?? dates[0] ?? '';
  }
  $('calendar').replaceChildren(calendarTable(month, view.days));
  renderDay(view.days);

  const { stale, text } = freshness(votes.lastSync, new Date());
  $('attendance-notes').replaceChildren(
    ...view.cannot.map(({ kind, names }) =>
      h('p', {}, `Can’t make it (${kindLabel(kind)}): ${names.join(', ')}`),
    ),
    ...view.added.map(({ text: option, names }) =>
      h('p', {}, `Member’s option “${option}”: ${names.join(', ') || 'nobody'}`),
    ),
    h(
      'p',
      { class: stale ? 'stale' : 'hint' },
      stale
        ? `Votes were last collected ${text}, so newer ones may be missing. Check the Vote collection runs on GitHub.`
        : `Votes collected ${text}.`,
    ),
  );
}

/** @param {string} kind */
const kindLabel = (kind) => weekdayName(kind).replace('-', ' ');

const people = (/** @type {number} */ count) => `${count} ${count === 1 ? 'person' : 'people'}`;

/** @param {string} date */
function longDate(date) {
  const { year, month } = parseYearMonth(date.slice(0, 7));
  const day = daysIn(year, month).find((candidate) => candidate.date === date);
  return `${weekdayName(day?.weekday ?? '')} ${formatDateOption(date)}`;
}

/**
 * @param {string} month
 * @param {Record<string, import('./rules/attendance.js').DayAttendance>} days
 */
function calendarTable(month, days) {
  const { year, month: number } = parseYearMonth(month);
  const all = daysIn(year, number);
  const weeks = [...new Set(all.map((day) => day.week))].map((week) =>
    WEEKDAYS.map((weekday) => all.find((day) => day.week === week && day.weekday === weekday)),
  );
  const cell = (/** @type {import('./rules/calendar.js').MonthDay | undefined} */ day) => {
    if (!day) return h('td');
    const number_ = String(Number(day.date.slice(8)));
    const found = days[day.date];
    if (!found) return h('td', {}, number_);
    const choose = h(
      'button',
      {
        type: 'button',
        'data-date': day.date,
        'aria-pressed': day.date === state.day,
        'aria-label': `${longDate(day.date)}, ${people(found.people)}`,
        onclick: () => {
          state.day = day.date;
          for (const other of $('calendar').querySelectorAll('button')) {
            other.setAttribute('aria-pressed', String(other.dataset.date === day.date));
          }
          renderDay(days);
        },
      },
      h('span', {}, number_),
      h('span', { class: found.people > 0 ? 'ball' : 'ball none' }, String(found.people)),
    );
    return h('td', {}, choose);
  };
  return h(
    'table',
    { class: 'calendar' },
    h('caption', { class: 'visually-hidden' }, `People who can come, ${monthLabel(month)}`),
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        ...WEEKDAYS.map((weekday) => h('th', { scope: 'col' }, weekdayName(weekday).slice(0, 3))),
      ),
    ),
    h('tbody', {}, ...weeks.map((week) => h('tr', {}, ...week.map(cell)))),
  );
}

/** @param {Record<string, import('./rules/attendance.js').DayAttendance>} days */
function renderDay(days) {
  const found = days[state.day];
  if (!found) {
    $('day').replaceChildren();
    return;
  }
  $('day').replaceChildren(
    h('h3', {}, longDate(state.day)),
    h('p', {}, `${people(found.people)} can come`),
    ...found.slots.map(({ slot, names }) =>
      h(
        'div',
        { class: 'slot' },
        h(
          'h4',
          {},
          h('span', { class: names.length > 0 ? 'ball' : 'ball none' }, String(names.length)),
          slot,
        ),
        names.length > 0
          ? h('ul', { class: 'names' }, ...names.map((name) => h('li', {}, name)))
          : h('p', {}, 'Nobody yet'),
      ),
    ),
  );
}

/** @param {number} step */
function moveMonth(step) {
  const { year, month } = parseYearMonth(state.attendanceMonth);
  const index = year * 12 + month - 1 + step;
  state.attendanceMonth = monthKey({ year: Math.floor(index / 12), month: (index % 12) + 1 });
  state.day = '';
  renderAttendance();
}

// -- settings

function renderSettings() {
  const settings = group();
  const sendDay = h('input', {
    type: 'number',
    class: 'send-day',
    min: '1',
    max: '28',
    value: settings.sendDay,
    oninput: () => {
      // An empty box must be reported as a problem, not read as zero.
      settings.sendDay = sendDay.value === '' ? Number.NaN : Number(sendDay.value);
      refresh();
    },
  });
  const style = (/** @type {'monthly' | 'weekly'} */ value, /** @type {string} */ label) =>
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'radio',
        name: 'style',
        checked: settings.style === value,
        onchange: () => {
          settings.style = value;
          renderSettings();
          refresh();
          focusIn('settings', 'input[type="radio"]:checked');
        },
      }),
      label,
    );

  $('settings').replaceChildren(
    h(
      'fieldset',
      {},
      h('legend', {}, 'When'),
      h('label', { class: 'inline' }, 'Send next month’s polls on day', sendDay),
      h('p', { class: 'hint' }, 'From 1 to 28. GitHub may start a few hours late.'),
    ),
    h(
      'fieldset',
      {},
      h('legend', {}, 'Poll style'),
      style('monthly', 'One poll per weekday, listing its dates'),
      style('weekly', 'One poll per week, listing its days'),
    ),
    h(
      'fieldset',
      {},
      h('legend', {}, 'Days'),
      h(
        'p',
        { class: 'hint' },
        settings.style === 'weekly'
          ? `Up to ${MAX_WEEKLY_SLOTS} timings across the week.`
          : `Up to ${MAX_MONTHLY_SLOTS} timings per day.`,
      ),
      ...WEEKDAYS.map(dayRow),
    ),
    h('fieldset', {}, h('legend', {}, 'Public holidays'), holidayRow()),
  );
}

/** @param {import('./rules/calendar.js').Weekday} weekday */
function dayRow(weekday) {
  const settings = group();
  const day = settings.days[weekday];
  const name = weekdayName(weekday);
  const toggle = h('input', {
    type: 'checkbox',
    checked: Boolean(day),
    onchange: () => {
      if (toggle.checked) {
        // Restore what was saved, so unticking and ticking again loses nothing.
        const before = state.saved[state.alias]?.days[weekday];
        settings.days[weekday] = before
          ? structuredClone(before)
          : { slots: [''], venue: '', allowAddingOptions: false };
      } else delete settings.days[weekday];
      settings.days = inWeekOrder(settings.days);
      const row = dayRow(weekday);
      current.replaceWith(row);
      row.querySelector('input')?.focus();
      refresh();
    },
  });

  const options = h('div', { class: 'day-options' });
  if (day) {
    options.append(slotEditor(name, day));
    if (settings.style === 'monthly') {
      const adding = h('input', {
        type: 'checkbox',
        checked: day.allowAddingOptions,
        onchange: () => {
          day.allowAddingOptions = adding.checked;
          refresh();
        },
      });
      options.append(
        venueEditor(name, day),
        h('label', { class: 'check' }, adding, 'Members can add options'),
      );
    }
  }
  const current = h(
    'div',
    { class: 'day-row' },
    h('label', { class: 'check' }, toggle, name),
    options,
  );
  return current;
}

/**
 * Key order is part of the file, so keep it steady however days are ticked.
 * @param {GroupSettings['days']} days
 */
const inWeekOrder = (days) =>
  /** @type {GroupSettings['days']} */ (
    Object.fromEntries(WEEKDAYS.flatMap((day) => (days[day] ? [[day, days[day]]] : [])))
  );

function holidayRow() {
  const { holidays } = group();
  const options = h('div', { class: 'day-options' });
  const fill = () =>
    options.replaceChildren(
      ...(holidays.enabled
        ? [
            slotEditor('Public holidays', holidays),
            venueEditor('Public holidays', holidays),
            h(
              'p',
              { class: 'hint' },
              `Up to ${MAX_HOLIDAY_SLOTS} timings. Holidays are left out of the other polls.`,
            ),
          ]
        : [h('p', { class: 'hint' }, 'Holidays stay in the other polls like any other day.')]),
    );
  const toggle = h('input', {
    type: 'checkbox',
    checked: holidays.enabled,
    onchange: () => {
      holidays.enabled = toggle.checked;
      fill();
      refresh();
    },
  });
  fill();
  return h(
    'div',
    { class: 'day-row' },
    h('label', { class: 'check' }, toggle, 'Own poll'),
    options,
  );
}

/**
 * @param {string} name
 * @param {{ slots: string[] }} day
 */
function slotEditor(name, day) {
  const list = h('div', { class: 'slots' });
  const fill = () => {
    list.replaceChildren(
      ...day.slots.map((slot, index) => {
        const box = h('input', {
          value: slot,
          placeholder: '7-10pm',
          'aria-label': `${name} timing ${index + 1}`,
          oninput: () => {
            day.slots[index] = box.value.trim();
            refresh();
          },
        });
        const remove = h(
          'button',
          {
            type: 'button',
            'aria-label': `Remove ${name} timing ${index + 1}`,
            disabled: day.slots.length === 1,
            onclick: () => {
              day.slots.splice(index, 1);
              fill();
              list.querySelector('input')?.focus();
              refresh();
            },
          },
          '×',
        );
        return h('span', { class: 'timing' }, box, remove);
      }),
      h(
        'button',
        {
          type: 'button',
          class: 'quiet',
          'aria-label': `Add a ${name} timing`,
          onclick: () => {
            day.slots.push('');
            fill();
            [...list.querySelectorAll('input')].at(-1)?.focus();
            refresh();
          },
        },
        'Add timing',
      ),
    );
  };
  fill();
  return list;
}

/**
 * @param {string} name
 * @param {{ venue: string }} day
 */
function venueEditor(name, day) {
  const box = h('input', {
    value: day.venue,
    placeholder: 'None',
    'aria-label': `${name} venue`,
    oninput: () => {
      day.venue = box.value.trim();
      refresh();
    },
  });
  return h('label', { class: 'venue' }, 'Venue', box);
}

// -- polls and sending

function renderPolls() {
  const { alias, planMonth, record, holidays } = state;
  const months = selectableMonths(holidays, today());
  if (!months.includes(planMonth)) state.planMonth = months[0] ?? planMonth;
  $('plan-month').replaceChildren(
    ...months.map((month) =>
      h('option', { value: month, selected: month === state.planMonth }, monthLabel(month)),
    ),
  );

  const month = state.planMonth;
  const label = monthLabel(month);
  const sent = record[month]?.[alias] ?? {};
  const settled = isSettled(record, month, alias);
  // The page knows which polls went out, not the settings they were built from.
  let status = settled
    ? `${label} polls have been sent. Below is what the current settings would send.`
    : `Nothing sent for ${label} yet.`;
  if (Object.values(sent).some((entry) => entry?.status === 'claimed')) {
    status = `Some ${label} polls may not have been sent. Check the group and the runs on GitHub.`;
  }

  let blocked = sendBlockedBy({
    hasToken: token !== '',
    saved: Boolean(state.saved[alias]),
    changed: !same(state.saved[alias], state.draft[alias]),
    busy: state.sending,
  });

  if (settingsProblems({ [alias]: group() }).length > 0) {
    $('polls').replaceChildren(
      h('p', { class: 'hint' }, 'Fix the settings to see a preview. The problem is shown below.'),
    );
  } else {
    try {
      const target = parseYearMonth(month);
      const { items, degraded } = buildGroupPolls({
        target,
        group: group(),
        holidays: {
          covered: coversYear(holidays, target.year),
          dates: holidaysInMonth(holidays, target.year, target.month),
        },
        today: today(),
      });
      if (degraded) status += ` There is no holiday data for ${target.year} yet.`;
      if (items.length === 0) blocked ||= `No dates are left in ${label}.`;
      $('polls').replaceChildren(
        ...items.map((item) => pollCard(item, sent[item.kind]?.status, settled)),
      );
    } catch (error) {
      blocked ||= messageOf(error);
      $('polls').replaceChildren(h('p', { class: 'error' }, messageOf(error)));
    }
  }

  $('polls-status').textContent = status;
  button('send').textContent = settled
    ? `Send ${label} polls to ${alias} again`
    : `Send ${label} polls to ${alias} now`;
  button('send').disabled = blocked !== '';
  // While a send runs, its own progress says more than the reason does.
  $('send-status').replaceChildren(...state.sendMessage, state.sending ? '' : ` ${blocked}`);
}

/**
 * @param {import('./rules/polls.js').Item} item
 * @param {string | undefined} status
 * @param {boolean} settled
 */
function pollCard(item, status, settled) {
  const states = { delivered: 'Sent', claimed: 'May have been sent' };
  const text =
    states[/** @type {keyof typeof states} */ (status)] ??
    (settled ? 'Not part of what was sent' : 'Not sent');
  return h(
    'article',
    { class: 'poll' },
    h(
      'header',
      {},
      h('h3', {}, item.type === 'poll' ? item.question : item.text),
      h('span', { class: 'state' }, text),
    ),
    ...(item.type === 'poll'
      ? [h('ul', {}, ...item.options.map((option) => h('li', {}, option)))]
      : []),
  );
}

/** @param {...(string | Node)} message */
function sayAboutSend(...message) {
  state.sendMessage = message;
  if (state.alias) renderPolls();
}

/** Check the record as it is now, then send or ask first. (005 R38) */
async function startSend() {
  const { alias, planMonth: month } = state;
  state.sending = true;
  sayAboutSend('Checking what has been sent…');
  try {
    state.record = await github.readDeliveries();
  } catch (error) {
    state.sending = false;
    sayAboutSend(`Nothing was sent. ${messageOf(error)}`);
    return;
  }
  const before = state.record[month]?.[alias];
  if (!isSettled(state.record, month, alias)) {
    await dispatch(alias, month, before, false);
    return;
  }

  const unsure = Object.values(before ?? {}).some((entry) => entry?.status === 'claimed');
  $('resend-title').textContent = unsure
    ? `${monthLabel(month)} polls may already be in ${alias}`
    : `${monthLabel(month)} polls were already sent to ${alias}`;
  $('resend-text').textContent =
    'Sending again posts a second set of polls to the group. Votes on the first set won’t carry over.';
  sayAboutSend('');
  if (await confirmIn('resend-dialog', 'resend-confirm')) {
    await dispatch(alias, month, before, true);
  } else {
    state.sending = false;
    sayAboutSend('Nothing was sent.');
  }
}

/**
 * Open a dialog; true only when its confirming button was pressed.
 * @param {string} dialogId
 * @param {string} confirmId
 * @returns {Promise<boolean>}
 */
function confirmIn(dialogId, confirmId) {
  const box = dialog(dialogId);
  return new Promise((resolve) => {
    const confirm = () => box.close('yes');
    button(confirmId).addEventListener('click', confirm);
    box.addEventListener(
      'close',
      () => {
        button(confirmId).removeEventListener('click', confirm);
        resolve(box.returnValue === 'yes');
      },
      { once: true },
    );
    box.returnValue = '';
    box.showModal();
  });
}

/**
 * @param {string} alias
 * @param {string} month
 * @param {GroupRecord | undefined} before
 * @param {boolean} force
 */
async function dispatch(alias, month, before, force) {
  let run;
  try {
    run = await github.send({ alias, month, force });
  } catch (error) {
    state.sending = false;
    sayAboutSend(`Nothing was sent. ${messageOf(error)}`);
    return;
  }
  const what = `${monthLabel(month)} polls for ${alias}`;
  const link = () =>
    h('a', { href: run, target: '_blank', rel: 'noopener noreferrer' }, 'Watch it on GitHub');
  sayAboutSend(`GitHub accepted the request for ${what}. This usually takes a minute. `, link());

  const giveUp = Date.now() + CHECK_FOR_MS;
  while (Date.now() < giveUp) {
    await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
    try {
      state.record = await github.readDeliveries();
    } catch {
      continue; // The send itself is unaffected; look again next time.
    }
    const progress = deliveryProgress(before, state.record[month]?.[alias]);
    if (progress === 'delivered') {
      state.sending = false;
      state.registrations = await github.readRegistrations().catch(() => state.registrations);
      renderSummary();
      renderAttendance();
      sayAboutSend(`${what} were sent.`);
      return;
    }
    if (progress === 'sending') sayAboutSend(`Sending ${what}. `, link());
  }
  state.sending = false;
  sayAboutSend(`${what} are not confirmed yet. Check the run before sending again. `, link());
}

// ---------------------------------------------------------------------- saving

function renderSaveBar() {
  const changed = hasChanges();
  $('save-bar').hidden = !changed;
  if (!changed) return;
  const problems = settingsProblems(state.draft);
  const count = describeChanges(state.saved, state.draft).length;
  $('save-status').replaceChildren(
    problems.length > 0
      ? h('ul', { class: 'error' }, ...problems.map((problem) => h('li', {}, problem)))
      : count === 1
        ? 'You have 1 unsaved change.'
        : `You have ${count} unsaved changes.`,
  );
  button('review').disabled = problems.length > 0;
}

function reviewChanges() {
  if (token === '') {
    openTokenDialog();
    return;
  }
  const { saved, draft, record } = state;
  const notices = Object.entries(draft).flatMap(([alias, settings]) => {
    if (same(saved[alias], settings)) return [];
    const notice = saveNotice({ today: today(), record, alias, group: settings });
    const chatId = saved[alias]
      ? ''
      : `${alias}: add its chat ID to TELEGRAM_DESTINATIONS on GitHub too, or it is sent nothing.`;
    return [notice, chatId].filter(Boolean);
  });
  $('save-changes').replaceChildren(
    ...describeChanges(saved, draft).map((change) => h('li', {}, change)),
  );
  $('save-notices').replaceChildren(...notices.map((notice) => h('p', {}, notice)));
  $('save-error').textContent = '';
  dialog('save-dialog').showModal();
}

async function save() {
  const saving = clone(state.draft);
  const aliases = Object.keys({ ...state.saved, ...saving }).filter(
    (alias) => !same(state.saved[alias], saving[alias]),
  );
  button('save-confirm').disabled = true;
  try {
    state.sha = await github.saveSettings(
      saving,
      state.sha,
      `chore(settings): update ${aliases.join(', ')} from the dashboard`,
    );
    state.saved = saving;
    dialog('save-dialog').close();
    refresh();
  } catch (error) {
    const stale = reasonOf(error) === 'stale';
    $('save-error').textContent = stale
      ? `${messageOf(error)} Your edits are still here. To start from the latest version, cancel, discard your changes and reload the page.`
      : messageOf(error);
  } finally {
    button('save-confirm').disabled = false;
  }
}

function discard() {
  state.draft = clone(state.saved);
  if (!state.draft[state.alias]) state.alias = Object.keys(state.draft)[0] ?? '';
  renderAll();
}

// ------------------------------------------------------------- groups and token

function openGroupDialog() {
  input('group-name').value = '';
  $('group-error').textContent = '';
  dialog('group-dialog').showModal();
}

/** @param {SubmitEvent} event */
function addGroup(event) {
  event.preventDefault();
  const alias = input('group-name').value.trim();
  const problem = !ALIAS.test(alias)
    ? 'Start with a letter and use up to 32 lowercase letters, digits or hyphens.'
    : state.draft[alias]
      ? 'There is already a group with this name.'
      : '';
  $('group-error').textContent = problem;
  if (problem) return;
  state.draft[alias] = state.saved[alias] ? structuredClone(state.saved[alias]) : defaultGroup();
  state.alias = alias;
  dialog('group-dialog').close();
  renderAll();
}

function removeGroup() {
  delete state.draft[state.alias];
  state.alias = Object.keys(state.draft)[0] ?? '';
  renderAll();
}

function openTokenDialog() {
  input('token-input').value = '';
  $('token-error').textContent = '';
  button('token-remove').hidden = readToken() === '';
  dialog('token-dialog').showModal();
}

/** @param {string} value */
async function useToken(value) {
  token = value;
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Without storage the token still works until the page is closed.
  }
  dialog('token-dialog').close();
  // Only votes depend on the token, so unsaved edits stay as they are.
  await loadVotes();
  if (state.tokenRejected) {
    showBanner(
      'GitHub rejected this token. Copy it again in full.',
      'Replace token',
      openTokenDialog,
    );
  } else $('banner').hidden = true;
  if ($('main').hidden) await load();
  else renderAll();
}

/** @param {SubmitEvent} event */
function saveToken(event) {
  event.preventDefault();
  const value = input('token-input').value.trim();
  if (!/^[A-Za-z0-9_]+$/.test(value)) {
    $('token-error').textContent = 'Paste the token exactly as GitHub shows it.';
    return;
  }
  void useToken(value);
}

// ----------------------------------------------------------------------- start

function start() {
  $('month-back').addEventListener('click', () => moveMonth(-1));
  $('month-forward').addEventListener('click', () => moveMonth(1));
  $('plan-month').addEventListener('change', (event) => {
    state.planMonth = /** @type {HTMLSelectElement} */ (event.target).value;
    if (!state.sending) state.sendMessage = [];
    renderPolls();
  });
  $('send').addEventListener('click', () => void startSend());
  $('discard').addEventListener('click', discard);
  $('review').addEventListener('click', reviewChanges);
  $('save-confirm').addEventListener('click', () => void save());
  $('add-group').addEventListener('click', openGroupDialog);
  $('group-form').addEventListener('submit', (event) => addGroup(/** @type {any} */ (event)));
  $('remove-group').addEventListener('click', removeGroup);
  $('token-button').addEventListener('click', openTokenDialog);
  $('token-form').addEventListener('submit', (event) => saveToken(/** @type {any} */ (event)));
  $('token-remove').addEventListener('click', () => void useToken(''));
  for (const close of document.querySelectorAll('[data-close]')) {
    close.addEventListener('click', () => close.closest('dialog')?.close());
  }
  window.addEventListener('beforeunload', (event) => {
    if (hasChanges()) event.preventDefault();
  });
  void load();
}

// Another site could frame this page and trick a click into sending polls. The
// header that forbids it cannot be set on GitHub Pages.
if (window.top === window.self) start();
