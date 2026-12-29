import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daysIn, weekdayDates } from '../site/rules/calendar.js';

test('weekdayDates returns every Friday in September 2026', () => {
  assert.deepEqual(weekdayDates(2026, 9, 'friday'), [
    '2026-09-04',
    '2026-09-11',
    '2026-09-18',
    '2026-09-25',
  ]);
});

test('weekdayDates returns five Fridays in May 2026', () => {
  assert.equal(weekdayDates(2026, 5, 'friday').length, 5);
});

// AC5 (R5): every and only Saturday, ascending.
test('weekdayDates returns every Saturday in September 2026', () => {
  assert.deepEqual(weekdayDates(2026, 9, 'saturday'), [
    '2026-09-05',
    '2026-09-12',
    '2026-09-19',
    '2026-09-26',
  ]);
});

test('weekdayDates returns five Saturdays in August 2026', () => {
  assert.deepEqual(weekdayDates(2026, 8, 'saturday'), [
    '2026-08-01',
    '2026-08-08',
    '2026-08-15',
    '2026-08-22',
    '2026-08-29',
  ]);
});

// Leap-year boundary: February 2028 has 29 days, and the 29th is a Tuesday.
test('weekdayDates handles a leap February', () => {
  assert.deepEqual(weekdayDates(2028, 2, 'saturday'), [
    '2028-02-05',
    '2028-02-12',
    '2028-02-19',
    '2028-02-26',
  ]);
});

// AC40 (R42): Sundays are derived by the same UTC-only arithmetic.
test('weekdayDates returns every Sunday in September 2026', () => {
  assert.deepEqual(weekdayDates(2026, 9, 'sunday'), [
    '2026-09-06',
    '2026-09-13',
    '2026-09-20',
    '2026-09-27',
  ]);
});

// A month can open on a Sunday and still hold five of them.
test('weekdayDates returns five Sundays in March 2026', () => {
  assert.deepEqual(weekdayDates(2026, 3, 'sunday'), [
    '2026-03-01',
    '2026-03-08',
    '2026-03-15',
    '2026-03-22',
    '2026-03-29',
  ]);
});

// 005 R7: weeks run Monday to Sunday and are cut at the month's edges.
test('daysIn numbers weeks from Monday within the month', () => {
  const january = daysIn(2027, 1); // 1 Jan 2027 is a Friday
  const week = (date: string) => january.find((day) => day.date === date)?.week;
  assert.equal(january.length, 31);
  assert.deepEqual([week('2027-01-01'), week('2027-01-03'), week('2027-01-04')], [1, 1, 2]);
  assert.equal(week('2027-01-31'), 5);
  // March 2027 opens on a Monday, so its first week must be 1 rather than 2.
  assert.equal(daysIn(2027, 3)[0]?.week, 1);
});
