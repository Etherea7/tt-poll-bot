import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildPolls,
  CMI_OPTION,
  MAX_OPTION_LENGTH,
  MAX_POLL_OPTIONS,
  MAX_QUESTION_LENGTH,
  slotOptions,
} from '../src/polls.ts';

const SEPT = { year: 2026, month: 9 };
// May 2026 is the worst realistic case: five Fridays AND five Saturdays.
const MAY = { year: 2026, month: 5 };

const kinds = (built: ReturnType<typeof buildPolls>) => built.polls.map((poll) => poll.kind);
const poll = (built: ReturnType<typeof buildPolls>, kind: string) => {
  const found = built.polls.find((candidate) => candidate.kind === kind);
  assert.ok(found, `expected a ${kind} poll`);
  return found;
};

// AC36 (R38): ordered by date, then by slot.
test('slotOptions produces every date-and-slot combination in order', () => {
  assert.deepEqual(slotOptions(['2026-09-05', '2026-09-12'], ['10am-12pm', '7-9pm']), [
    '5 Sep, 10am-12pm',
    '5 Sep, 7-9pm',
    '12 Sep, 10am-12pm',
    '12 Sep, 7-9pm',
  ]);
});

// AC34 (R44, R35, R45, R42): the exact agreed questions.
test('buildPolls uses the agreed poll questions', () => {
  const built = buildPolls({ target: SEPT, holidayDates: ['2026-09-15'] });
  assert.equal(
    poll(built, 'fridays').question,
    'Friday TT Sessions @ marymount/bishan/northeast/tampines, 7-10pm',
  );
  assert.equal(
    poll(built, 'saturdays').question,
    'Saturday TT Sessions @ marymount/bishan/central/northeast',
  );
  assert.equal(poll(built, 'sundays').question, 'Sunday TT Sessions @ MOE Evans, 5-7pm');
  assert.equal(poll(built, 'holidays').question, 'Public Holiday TT Sessions');
});

// AC8 (R8, R42): four separate polls, none over the option ceiling.
test('buildPolls emits four separate polls within the option ceiling', () => {
  const built = buildPolls({
    target: MAY,
    // Midweek dates: a Fri/Sat/Sun holiday would shrink the poll being measured.
    holidayDates: ['2026-05-12', '2026-05-13', '2026-05-27'],
  });
  assert.deepEqual(kinds(built), ['fridays', 'saturdays', 'sundays', 'holidays']);
  assert.equal(poll(built, 'fridays').options.length, 6); // 5 Fridays + cmi
  assert.equal(poll(built, 'saturdays').options.length, 11); // 5 Saturdays x 2 slots + cmi
  assert.equal(poll(built, 'sundays').options.length, 6); // 5 Sundays + cmi
  for (const built_poll of built.polls) {
    assert.ok(
      built_poll.options.length <= MAX_POLL_OPTIONS,
      `${built_poll.kind} exceeded ${MAX_POLL_OPTIONS}`,
    );
  }
});

// AC41 (R43): every poll ends with the same opt-out option.
test('every poll offers cmi as its final option', () => {
  const built = buildPolls({ target: SEPT, holidayDates: ['2026-09-15'] });
  assert.equal(built.polls.length, 4);
  for (const built_poll of built.polls) {
    assert.equal(built_poll.options.at(-1), CMI_OPTION);
    assert.equal(
      built_poll.options.filter((option) => option === CMI_OPTION).length,
      1,
      `${built_poll.kind} repeated the cmi option`,
    );
  }
});

// AC42 (R46): each holiday is asked as a morning and an afternoon session.
test('the holiday poll splits every date into AM and PM', () => {
  const built = buildPolls({ target: SEPT, holidayDates: ['2026-09-15', '2026-09-16'] });
  assert.deepEqual(poll(built, 'holidays').options, [
    '15 Sep, AM',
    '15 Sep, PM',
    '16 Sep, AM',
    '16 Sep, PM',
    CMI_OPTION,
  ]);
});

// AC43 (R42): Sunday options carry the date alone; the time lives in the title.
test('the Sunday poll renders bare dates', () => {
  const built = buildPolls({ target: SEPT, holidayDates: [] });
  assert.deepEqual(poll(built, 'sundays').options, ['6 Sep', '13 Sep', '20 Sep', '27 Sep', 'cmi']);
});

// 004 AC1 (R1, R2, R3): a Friday holiday belongs to the holiday poll, and its
// month must never be announced as having no holidays.
test('a Friday holiday moves to the holiday poll instead of the Friday poll', () => {
  const built = buildPolls({ target: { year: 2027, month: 1 }, holidayDates: ['2027-01-01'] });
  assert.deepEqual(poll(built, 'holidays').options, ['1 Jan, AM', '1 Jan, PM', CMI_OPTION]);
  assert.deepEqual(poll(built, 'fridays').options, [
    '8 Jan',
    '15 Jan',
    '22 Jan',
    '29 Jan',
    CMI_OPTION,
  ]);
  assert.deepEqual(built.messages, []);
});

// 004 AC2 (R1, R2): the same precedence applies at the weekend.
test('Saturday and Sunday holidays move to the holiday poll', () => {
  const built = buildPolls({
    target: { year: 2027, month: 2 },
    holidayDates: ['2027-02-06', '2027-02-07', '2027-02-08'], // Sat, Sun, Mon
  });
  assert.deepEqual(poll(built, 'holidays').options, [
    '6 Feb, AM',
    '6 Feb, PM',
    '7 Feb, AM',
    '7 Feb, PM',
    '8 Feb, AM',
    '8 Feb, PM',
    CMI_OPTION,
  ]);
  assert.equal(poll(built, 'saturdays').options[0], '13 Feb, 10am-12pm');
  assert.equal(poll(built, 'sundays').options[0], '14 Feb');
});

// 004 AC3 (R1): five holidays is the most any month in the snapshot holds.
test('the busiest holiday month on record still fits one poll', () => {
  const built = buildPolls({
    target: { year: 2023, month: 1 },
    holidayDates: ['2023-01-01', '2023-01-02', '2023-01-22', '2023-01-23', '2023-01-24'],
  });
  assert.equal(poll(built, 'holidays').options.length, 11);
});

// AC9 (R9): non-anonymous, multi-select.
test('every poll is non-anonymous and allows multiple answers', () => {
  const built = buildPolls({ target: SEPT, holidayDates: ['2026-09-15'] });
  for (const built_poll of built.polls) {
    assert.equal(built_poll.isAnonymous, false);
    assert.equal(built_poll.allowsMultipleAnswers, true);
  }
});

// AC38 (R40): members may add slots to the Saturday poll only.
test('only the Saturday poll allows adding options', () => {
  const built = buildPolls({ target: SEPT, holidayDates: ['2026-09-15'] });
  assert.equal(poll(built, 'saturdays').allowAddingOptions, true);
  assert.equal(poll(built, 'fridays').allowAddingOptions, false);
  assert.equal(poll(built, 'sundays').allowAddingOptions, false);
  assert.equal(poll(built, 'holidays').allowAddingOptions, false);
});

// AC10 (R10): Telegram text limits.
test('questions and options stay within Telegram length limits', () => {
  const built = buildPolls({ target: MAY, holidayDates: ['2026-05-13'] });
  for (const built_poll of built.polls) {
    assert.ok(built_poll.question.length <= MAX_QUESTION_LENGTH);
    for (const option of built_poll.options) {
      assert.ok(option.length <= MAX_OPTION_LENGTH, `option too long: ${option}`);
    }
  }
});

// AC16 (R16): a covered month with no holidays gets a message, not a poll.
test('a month with no holidays yields an informational message', () => {
  const built = buildPolls({ target: SEPT, holidayDates: [] });
  assert.deepEqual(kinds(built), ['fridays', 'saturdays', 'sundays']);
  assert.equal(built.messages.length, 1);
  assert.match(built.messages[0]?.text ?? '', /September 2026/);
});

// AC37 (R39): slots are configuration; changing their values needs no code change.
test('non-default slot values are honoured without a code change', () => {
  const built = buildPolls({
    target: SEPT, // September 2026 has four Saturdays
    holidayDates: [],
    slots: ['9-11am', '2-4pm'],
  });
  const options = poll(built, 'saturdays').options;
  assert.equal(options.length, 9); // 4 Saturdays x 2 slots + cmi
  assert.deepEqual(options.slice(0, 3), ['5 Sep, 9-11am', '5 Sep, 2-4pm', '12 Sep, 9-11am']);
});

// AC44 (R43, R41): cmi occupies one of the twelve options, so three slots no
// longer fit in any month — every month has at least four Saturdays.
test('a third configured slot now overflows even a four-Saturday month', () => {
  assert.throws(
    () =>
      buildPolls({
        target: SEPT, // four Saturdays
        holidayDates: [],
        slots: ['10am-12pm', '2-4pm', '7-9pm'], // 4 x 3 + cmi = 13
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /13/);
      assert.match(error.message, /12/);
      return true;
    },
  );
});

// AC39 (R41): overflow fails loudly rather than truncating.
test('buildPolls refuses to truncate when Saturday options overflow', () => {
  assert.throws(
    () =>
      buildPolls({
        target: MAY, // five Saturdays
        holidayDates: [],
        slots: ['10am-12pm', '2-4pm', '7-9pm'], // 5 x 3 + cmi = 16
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /16/);
      assert.match(error.message, /12/);
      return true;
    },
  );
});

// AC45 (R46, R41): AM/PM doubles the holiday poll, so a six-holiday month is
// refused rather than silently truncated.
test('buildPolls refuses a holiday month whose AM/PM options overflow', () => {
  assert.throws(
    () =>
      buildPolls({
        target: SEPT,
        // Six holidays, none on a Fri/Sat/Sun: 6 x 2 + cmi = 13.
        holidayDates: [
          '2026-09-01',
          '2026-09-02',
          '2026-09-03',
          '2026-09-08',
          '2026-09-09',
          '2026-09-10',
        ],
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /holidays/);
      assert.match(error.message, /13/);
      return true;
    },
  );
});
