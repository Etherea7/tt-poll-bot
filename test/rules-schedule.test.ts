import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDue, isSettled } from '../site/rules/schedule.js';

// 005 AC12 (R17): a late or dropped run is caught up by the next day's.
test('a group is due from its send day to the end of the month', () => {
  assert.equal(isDue('2027-01-23', 24), false);
  assert.equal(isDue('2027-01-24', 24), true);
  assert.equal(isDue('2027-01-26', 24), true);
  assert.equal(isDue('2027-02-01', 24), false);
});

// 005 R19: any entry settles the month, whatever style produced it.
test('any delivery entry settles a group for that month only', () => {
  const record = { '2027-02': { main: { fridays: { status: 'claimed' } }, club: {} } };
  assert.equal(isSettled(record, '2027-02', 'main'), true);
  assert.equal(isSettled(record, '2027-02', 'club'), false);
  assert.equal(isSettled(record, '2027-02', 'other'), false);
  assert.equal(isSettled(record, '2027-03', 'main'), false);
});
