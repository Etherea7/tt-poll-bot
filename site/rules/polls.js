import { daysIn, WEEKDAYS } from './calendar.js';
import { monthKey } from './clock.js';
import { formatDateOption, formatMonthLabel, formatSlotOption } from './format.js';

/** @typedef {import('./calendar.js').Weekday} Weekday */
/** @typedef {import('./clock.js').YearMonth} YearMonth */
/** @typedef {import('./settings.js').DaySettings} DaySettings */
/** @typedef {import('./settings.js').GroupSettings} GroupSettings */

/**
 * What one answer option means. Carried beside the option text so nothing later
 * has to parse a session back out of a label.
 * @typedef {{ readonly date: string, readonly slot: string }} SessionRef
 */

/**
 * `sessions` is aligned 1:1 with `options`; null marks the `cmi` answer.
 * @typedef {{
 *   readonly type: 'poll',
 *   readonly kind: string,
 *   readonly question: string,
 *   readonly options: readonly string[],
 *   readonly sessions: readonly (SessionRef | null)[],
 *   readonly isAnonymous: false,
 *   readonly allowsMultipleAnswers: true,
 *   readonly allowAddingOptions: boolean,
 * }} PollItem
 */

/** @typedef {{ readonly type: 'message', readonly kind: 'holidays', readonly text: string }} MessageItem */
/** @typedef {PollItem | MessageItem} Item */

/**
 * Telegram's maximum answer options per poll (Bot API 9.1 raised it to 12).
 * The published docs have also shown 1-10 in places, so 12 is treated as an
 * upper bound to guard against, never as headroom to rely on.
 */
export const MAX_POLL_OPTIONS = 12;

/** Telegram's text limits. (001 R10) */
export const MAX_QUESTION_LENGTH = 300;
export const MAX_OPTION_LENGTH = 100;

/**
 * The shared opt-out answer, appended to every poll. (001 R43)
 *
 * A multi-select poll cannot distinguish "not coming" from "has not voted yet",
 * so without this an organiser is left guessing at every silent member. It is an
 * ordinary option and therefore spends one of the twelve Telegram allows.
 */
export const CMI_OPTION = 'cmi';

const KIND = new RegExp(`^(?:(?:${WEEKDAYS.join('|')})s|week-[1-6]|holidays)$`);

/**
 * Whether a string names something a group can be sent. (005 R20)
 * @param {string} kind
 * @returns {boolean}
 */
export function isItemKind(kind) {
  return KIND.test(kind);
}

/**
 * @param {string} weekday
 * @returns {string}
 */
export function weekdayName(weekday) {
  return weekday.charAt(0).toUpperCase() + weekday.slice(1);
}

/** @param {string} venue */
const at = (venue) => (venue === '' ? '' : ` @ ${venue}`);

/**
 * The question for a poll whose dates all share the same timings. (005 R5, R6)
 *
 * A single timing goes in the question so the options stay bare dates.
 *
 * @param {string} label e.g. `Friday` or `Public Holiday`
 * @param {{ readonly slots: readonly string[], readonly venue: string }} day
 * @returns {string}
 */
export function datedQuestion(label, day) {
  const timing = day.slots.length === 1 ? `, ${day.slots[0]}` : '';
  return `${label} TT Sessions${at(day.venue)}${timing}`;
}

/**
 * One option of a weekly poll, e.g. `Fri 5 Mar, 7-10pm @ Bishan`. (005 R7)
 *
 * Days in one week can differ in venue, so each option names its own.
 *
 * @param {Weekday} weekday
 * @param {string} date
 * @param {string} slot
 * @param {string} venue
 * @returns {string}
 */
export function weeklyOption(weekday, date, slot, venue) {
  return `${weekdayName(weekday).slice(0, 3)} ${formatSlotOption(date, slot)}${at(venue)}`;
}

/**
 * @param {string} kind
 * @param {string} question
 * @param {readonly { text: string, session: SessionRef }[]} choices
 * @param {boolean} allowAddingOptions
 * @returns {PollItem}
 */
function pollItem(kind, question, choices, allowAddingOptions) {
  return {
    type: 'poll',
    kind,
    question,
    options: [...choices.map((choice) => choice.text), CMI_OPTION],
    sessions: [...choices.map((choice) => choice.session), null],
    isAnonymous: false,
    allowsMultipleAnswers: true,
    allowAddingOptions,
  };
}

/**
 * Every date-and-timing choice, ordered by date then by timing.
 * @param {readonly string[]} dates
 * @param {readonly string[]} slots
 */
function datedChoices(dates, slots) {
  return dates.flatMap((date) =>
    slots.map((slot) => ({
      text: slots.length === 1 ? formatDateOption(date) : formatSlotOption(date, slot),
      session: { date, slot },
    })),
  );
}

/**
 * @param {string} first
 * @param {string} last
 */
function dateRange(first, last) {
  if (first === last) return formatDateOption(first);
  // Weeks never cross a month, so the month is named once: `5-7 Mar`.
  return `${Number(first.slice(8, 10))}-${formatDateOption(last)}`;
}

/**
 * Build everything one group is sent for a target month.
 *
 * Pure: holiday dates and today's date are supplied by the caller, so the job
 * and the dashboard preview share it without sharing any I/O.
 *
 * `degraded` reports that the group wanted a holiday poll but holiday data does
 * not cover the year. Every date is then kept in its ordinary poll. (005 R11)
 *
 * @param {{
 *   target: YearMonth,
 *   group: GroupSettings,
 *   holidays: { readonly covered: boolean, readonly dates: readonly string[] },
 *   today?: string | undefined,
 * }} input
 * @returns {{ items: Item[], degraded: boolean }}
 */
export function buildGroupPolls({ target, group, holidays, today }) {
  const { year, month } = target;
  const separateHolidays = group.holidays.enabled && holidays.covered;
  const holidayDates = separateHolidays ? [...holidays.dates].sort() : [];

  // Only a send for the month already under way has dates to leave out. (R42)
  const from = today?.startsWith(monthKey(target)) ? today : '';
  const isUpcoming = (/** @type {string} */ date) => date >= from;

  // A holiday belongs to the holiday poll alone, whatever its weekday. (R8)
  const ordinary = daysIn(year, month).filter(
    (day) => isUpcoming(day.date) && !holidayDates.includes(day.date),
  );

  /** @type {Item[]} */
  const items =
    group.style === 'weekly' ? weeklyPolls(ordinary, group) : monthlyPolls(ordinary, group);

  const upcomingHolidays = holidayDates.filter(isUpcoming);
  if (upcomingHolidays.length > 0) {
    items.push(
      pollItem(
        'holidays',
        datedQuestion('Public Holiday', group.holidays),
        datedChoices(upcomingHolidays, group.holidays.slots),
        false,
      ),
    );
  } else if (separateHolidays && holidayDates.length === 0 && ordinary.length > 0) {
    // Silence cannot be told apart from a broken run. (001 R16)
    items.push({
      type: 'message',
      kind: 'holidays',
      text: `No public holidays in ${formatMonthLabel(year, month)}.`,
    });
  }

  assertWithinLimits(items, formatMonthLabel(year, month));
  return { items, degraded: group.holidays.enabled && !holidays.covered };
}

/**
 * One poll per selected weekday, listing that weekday's dates. (005 R5)
 * @param {readonly import('./calendar.js').MonthDay[]} days
 * @param {GroupSettings} group
 * @returns {Item[]}
 */
function monthlyPolls(days, group) {
  return WEEKDAYS.flatMap((weekday) => {
    const settings = group.days[weekday];
    const dates = days.filter((day) => day.weekday === weekday).map((day) => day.date);
    if (!settings || dates.length === 0) return [];
    return [
      pollItem(
        `${weekday}s`,
        datedQuestion(weekdayName(weekday), settings),
        datedChoices(dates, settings.slots),
        settings.allowAddingOptions,
      ),
    ];
  });
}

/**
 * One poll per week, listing that week's selected days. (005 R7)
 * @param {readonly import('./calendar.js').MonthDay[]} days
 * @param {GroupSettings} group
 * @returns {Item[]}
 */
function weeklyPolls(days, group) {
  const weeks = [...new Set(days.map((day) => day.week))];
  return weeks.flatMap((week) => {
    const offered = days.filter((day) => day.week === week && group.days[day.weekday]);
    const first = offered[0];
    const last = offered.at(-1);
    if (!first || !last) return [];
    const choices = offered.flatMap(({ date, weekday }) => {
      const { slots, venue } = /** @type {DaySettings} */ (group.days[weekday]);
      return slots.map((slot) => ({
        text: weeklyOption(weekday, date, slot, venue),
        session: { date, slot },
      }));
    });
    const question = `TT Sessions, ${dateRange(first.date, last.date)}`;
    return [pollItem(`week-${week}`, question, choices, false)];
  });
}

/**
 * Refuse to send rather than truncate. (001 R41, 005 R16)
 *
 * Validated settings only leave the holiday poll able to overflow, in a month
 * with six holidays; the check covers every poll so that stays true by test
 * rather than by reasoning.
 *
 * @param {readonly Item[]} items
 * @param {string} monthLabel
 */
function assertWithinLimits(items, monthLabel) {
  for (const item of items) {
    if (item.type !== 'poll') continue;
    if (item.options.length > MAX_POLL_OPTIONS) {
      throw new Error(
        `${item.kind} poll for ${monthLabel} needs ${item.options.length} options, ` +
          `exceeding the Telegram maximum of ${MAX_POLL_OPTIONS}. Remove a timing.`,
      );
    }
    if (item.question.length > MAX_QUESTION_LENGTH) {
      throw new Error(
        `${item.kind} question is ${item.question.length} characters, ` +
          `exceeding the Telegram maximum of ${MAX_QUESTION_LENGTH}.`,
      );
    }
    const long = item.options.find((option) => option.length > MAX_OPTION_LENGTH);
    if (long !== undefined) {
      throw new Error(
        `${item.kind} option "${long}" is ${long.length} characters, ` +
          `exceeding the Telegram maximum of ${MAX_OPTION_LENGTH}.`,
      );
    }
  }
}
