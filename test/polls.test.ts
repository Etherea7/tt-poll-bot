import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Item, PollItem } from '../site/rules/polls.js';
import { buildGroupPolls, CMI_OPTION, isItemKind, MAX_POLL_OPTIONS } from '../site/rules/polls.js';
import type { GroupSettings } from '../site/rules/settings.js';

const DAYS: GroupSettings['days'] = {
  friday: {
    slots: ['7-10pm'],
    venue: 'marymount/bishan/northeast/tampines',
    allowAddingOptions: false,
  },
  saturday: {
    slots: ['10am-12pm', '7-9pm'],
    venue: 'marymount/bishan/central/northeast',
    allowAddingOptions: true,
  },
  sunday: { slots: ['5-7pm'], venue: 'MOE Evans', allowAddingOptions: false },
};
const group = (over: Partial<GroupSettings> = {}): GroupSettings => ({
  sendDay: 25,
  style: 'monthly',
  days: DAYS,
  holidays: { enabled: true, slots: ['AM', 'PM'], venue: '' },
  ...over,
});
const NO_HOLIDAY_POLL = { enabled: false, slots: ['AM', 'PM'], venue: '' };
const covered = (...dates: string[]) => ({ covered: true, dates });
const MARCH = { year: 2027, month: 3 };
const MARCH_HOLIDAYS = covered('2027-03-10', '2027-03-26');

const kinds = (items: readonly Item[]) => items.map((item) => item.kind);
const poll = (items: readonly Item[], kind: string): PollItem => {
  const found = items.find((item) => item.kind === kind);
  assert.ok(found?.type === 'poll', `expected a ${kind} poll`);
  return found;
};

// 005 AC2 (R3-R6, R12): what `main` received before per-group settings existed.
test('the committed main settings reproduce the previous polls exactly', () => {
  type Before = { polls: object[]; messages: { kind: string; text: string }[] };
  const before = JSON.parse(readFileSync('test/fixtures/main-before-005.json', 'utf8')) as Record<
    string,
    Before
  >;
  const settings = JSON.parse(readFileSync('settings/groups.json', 'utf8')) as {
    main: GroupSettings;
  };
  const holidays: Record<string, string[]> = {
    '2027-03': ['2027-03-10', '2027-03-26'],
    '2027-01': ['2027-01-01'],
    '2026-09': [],
  };
  assert.equal(Object.keys(before).length, 3);
  for (const [month, expected] of Object.entries(before)) {
    const target = { year: Number(month.slice(0, 4)), month: Number(month.slice(5)) };
    const { items } = buildGroupPolls({
      target,
      group: settings.main,
      holidays: covered(...(holidays[month] ?? [])),
    });
    const polls = items
      .filter((item) => item.type === 'poll')
      .map(({ type: _type, sessions: _sessions, ...rest }) => rest);
    const messages = items
      .filter((item) => item.type === 'message')
      .map(({ type: _type, ...rest }) => rest);
    assert.deepEqual({ polls, messages }, expected, month);
  }
});

// 005 AC3 (R7, R8)
test('weekly style groups each week and moves holidays to their own poll', () => {
  const { items } = buildGroupPolls({
    target: MARCH,
    group: group({ style: 'weekly' }),
    holidays: MARCH_HOLIDAYS,
  });
  assert.deepEqual(kinds(items), ['week-1', 'week-2', 'week-3', 'week-4', 'holidays']);
  assert.equal(poll(items, 'week-1').question, 'TT Sessions, 5-7 Mar');
  assert.deepEqual(poll(items, 'week-1').options, [
    'Fri 5 Mar, 7-10pm @ marymount/bishan/northeast/tampines',
    'Sat 6 Mar, 10am-12pm @ marymount/bishan/central/northeast',
    'Sat 6 Mar, 7-9pm @ marymount/bishan/central/northeast',
    'Sun 7 Mar, 5-7pm @ MOE Evans',
    CMI_OPTION,
  ]);
  // Good Friday, 26 Mar, leaves the last week.
  assert.equal(poll(items, 'week-4').question, 'TT Sessions, 27-28 Mar');
  assert.deepEqual(poll(items, 'holidays').options, [
    '10 Mar, AM',
    '10 Mar, PM',
    '26 Mar, AM',
    '26 Mar, PM',
    CMI_OPTION,
  ]);
});

// 005 AC4 (R7), AC6 (R10)
test('with holidays off, holidays stay ordinary dates and weeks are cut at the month', () => {
  const january = buildGroupPolls({
    target: { year: 2027, month: 1 },
    group: group({ style: 'weekly', holidays: NO_HOLIDAY_POLL }),
    holidays: covered('2027-01-01'),
  });
  assert.equal(january.items.length, 5);
  assert.equal(poll(january.items, 'week-1').question, 'TT Sessions, 1-3 Jan');

  const march = buildGroupPolls({
    target: MARCH,
    group: group({ holidays: NO_HOLIDAY_POLL }),
    holidays: MARCH_HOLIDAYS,
  });
  assert.deepEqual(kinds(march.items), ['fridays', 'saturdays', 'sundays']);
  assert.ok(poll(march.items, 'fridays').options.includes('26 Mar'));
});

// 005 AC5 (R9, R10)
test('only a holidays-on group is told a covered month has none', () => {
  const september = { target: { year: 2026, month: 9 }, holidays: covered() };
  const on = buildGroupPolls({ ...september, group: group() });
  assert.deepEqual(on.items.at(-1), {
    type: 'message',
    kind: 'holidays',
    text: 'No public holidays in September 2026.',
  });
  const off = buildGroupPolls({ ...september, group: group({ holidays: NO_HOLIDAY_POLL }) });
  assert.ok(!kinds(off.items).includes('holidays'));
});

// 005 AC7 (R11)
test('without holiday coverage every date is kept and the result is degraded', () => {
  const input = { target: MARCH, holidays: { covered: false, dates: [] } };
  const on = buildGroupPolls({ ...input, group: group() });
  assert.equal(on.degraded, true);
  assert.deepEqual(kinds(on.items), ['fridays', 'saturdays', 'sundays']);
  assert.ok(poll(on.items, 'fridays').options.includes('26 Mar'));
  // A group that does not ask for holidays loses nothing, so is not degraded.
  const off = buildGroupPolls({ ...input, group: group({ holidays: NO_HOLIDAY_POLL }) });
  assert.equal(off.degraded, false);
});

// 005 AC8 (R12)
test('a week whose only date is a holiday produces no poll', () => {
  const { items } = buildGroupPolls({
    target: MARCH,
    group: group({ style: 'weekly', days: { friday: DAYS.friday } as GroupSettings['days'] }),
    holidays: MARCH_HOLIDAYS,
  });
  assert.deepEqual(kinds(items), ['week-1', 'week-2', 'week-3', 'holidays']);
  assert.equal(poll(items, 'week-1').question, 'TT Sessions, 5 Mar');
});

// 005 R6: one timing belongs in the question, several belong in the options.
test('a single holiday timing moves into the question', () => {
  const { items } = buildGroupPolls({
    target: MARCH,
    group: group({ holidays: { enabled: true, slots: ['2-6pm'], venue: 'Bishan' } }),
    holidays: MARCH_HOLIDAYS,
  });
  assert.equal(poll(items, 'holidays').question, 'Public Holiday TT Sessions @ Bishan, 2-6pm');
  assert.deepEqual(poll(items, 'holidays').options, ['10 Mar', '26 Mar', CMI_OPTION]);
});

// 005 AC11 (R16)
test('a month with six holidays is refused rather than truncated', () => {
  const dates = ['01', '02', '03', '08', '09', '10'].map((day) => `2027-03-${day}`);
  assert.throws(
    () => buildGroupPolls({ target: MARCH, group: group(), holidays: covered(...dates) }),
    /holidays.*13.*12/,
  );
});

// 005 AC30 (R42)
test('a current-month build leaves out dates already past', () => {
  const build = (today: string, over: Partial<GroupSettings> = {}) =>
    buildGroupPolls({ target: MARCH, group: group(over), holidays: MARCH_HOLIDAYS, today }).items;
  assert.deepEqual(poll(build('2027-03-15'), 'fridays').options, ['19 Mar', CMI_OPTION]);
  assert.deepEqual(poll(build('2027-03-15'), 'holidays').options, [
    '26 Mar, AM',
    '26 Mar, PM',
    CMI_OPTION,
  ]);
  assert.ok(poll(build('2027-03-19'), 'fridays').options.includes('19 Mar')); // today counts
  // Past holidays are not "no holidays": nothing is announced.
  assert.deepEqual(kinds(build('2027-03-27')), ['saturdays', 'sundays']);
  assert.deepEqual(build('2027-03-29'), []);
  // A future month is unaffected.
  assert.equal(build('2027-02-24').length, 4);
});

// 005 R12, R21 and 006 R1: every option is paired with what it means.
test('every poll keeps its shape, limits and option meanings', () => {
  for (const style of ['monthly', 'weekly'] as const) {
    const { items } = buildGroupPolls({
      target: { year: 2027, month: 5 },
      group: group({ style }),
      holidays: covered('2027-05-01', '2027-05-17', '2027-05-20'),
    });
    for (const item of items) {
      assert.ok(item.type === 'poll' && isItemKind(item.kind));
      assert.equal(item.isAnonymous, false);
      assert.equal(item.allowsMultipleAnswers, true);
      assert.equal(item.allowAddingOptions, item.kind === 'saturdays');
      assert.ok(item.options.length <= MAX_POLL_OPTIONS);
      assert.equal(item.options.filter((option) => option === CMI_OPTION).length, 1);
      assert.equal(item.options.at(-1), CMI_OPTION);
      assert.equal(item.sessions.length, item.options.length);
      assert.equal(item.sessions.at(-1), null);
      assert.ok(item.sessions.slice(0, -1).every((session) => session?.slot));
    }
  }
});

test('isItemKind accepts weekdays, weeks and holidays only', () => {
  for (const kind of ['mondays', 'fridays', 'week-1', 'week-6', 'holidays']) {
    assert.equal(isItemKind(kind), true, kind);
  }
  for (const kind of ['friday', 'week-0', 'week-7', 'week-', 'roster', '']) {
    assert.equal(isItemKind(kind), false, kind);
  }
});
