import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeChanges } from '../site/rules/changes.js';
import { selectableMonths } from '../site/rules/holidays.js';
import { deliveryProgress, nextSend, saveNotice, sendBlockedBy } from '../site/rules/schedule.js';
import type { GroupSettings } from '../site/rules/settings.js';

const group = (over: Partial<GroupSettings> = {}): GroupSettings => ({
  sendDay: 24,
  style: 'monthly',
  days: { friday: { slots: ['7-10pm'], venue: 'Bishan', allowAddingOptions: false } },
  holidays: { enabled: true, slots: ['AM', 'PM'], venue: '' },
  ...over,
});
const sent = { '2027-04': { club: { fridays: { status: 'delivered', claimId: 'a' } } } };
const at = (today: string, record = {}) => ({ today, record, alias: 'club', group: group() });

// 005 AC18 (R25)
test('the next send is this month until the group is settled, then next month', () => {
  assert.deepEqual(nextSend(at('2027-03-10')), {
    due: false,
    date: '2027-03-24',
    month: { year: 2027, month: 4 },
  });
  assert.deepEqual(nextSend(at('2027-03-24')), {
    due: true,
    date: '2027-03-24',
    month: { year: 2027, month: 4 },
  });
  for (const today of ['2027-03-10', '2027-03-28']) {
    assert.deepEqual(nextSend(at(today, sent)), {
      due: false,
      date: '2027-04-24',
      month: { year: 2027, month: 5 },
    });
  }
  assert.equal(nextSend(at('2026-12-30', { '2027-01': sent['2027-04'] })).date, '2027-01-24');
});

// 005 AC22 (R31)
test('saving warns about a settled group and about one that is about to be sent', () => {
  assert.match(saveNotice(at('2027-03-28', sent)), /April 2027.*already.*from May 2027/);
  assert.match(saveNotice(at('2027-03-28')), /next daily run/);
  assert.equal(saveNotice(at('2027-03-10')), '');
});

// 005 AC26 (R37)
test('months run from the current one to the last with holiday data', () => {
  const rows = [
    { date: '2027-01-01', name: 'New Year' },
    { date: '2027-06-01', name: 'Fake' },
  ];
  assert.deepEqual(selectableMonths(rows, '2027-03-15'), [
    '2027-03',
    '2027-04',
    '2027-05',
    '2027-06',
  ]);
  // Even with stale holiday data the current month can be sent.
  assert.deepEqual(selectableMonths(rows, '2028-01-01'), ['2028-01']);
});

// 005 AC29 (R40)
test('sending is blocked with a reason until everything is ready', () => {
  const ready = { hasToken: true, saved: true, changed: false, busy: false };
  assert.equal(sendBlockedBy(ready), '');
  assert.match(sendBlockedBy({ ...ready, hasToken: false }), /token/);
  assert.match(sendBlockedBy({ ...ready, changed: true }), /[Ss]ave/);
  assert.match(sendBlockedBy({ ...ready, saved: false }), /[Ss]ave/);
  assert.match(sendBlockedBy({ ...ready, busy: true }), /in progress/);
});

// 005 AC29 (R41): a resend must not count the previous delivery as its own.
test('progress is read from the delivery record, not assumed from the request', () => {
  const entry = (status: string, claimId: string) => ({ fridays: { status, claimId } });
  const old = entry('delivered', '1');
  assert.equal(deliveryProgress(undefined, undefined), 'waiting');
  assert.equal(deliveryProgress(old, old), 'waiting');
  assert.equal(deliveryProgress(old, entry('claimed', '2')), 'sending');
  assert.equal(deliveryProgress(undefined, entry('delivered', '2')), 'delivered');
  assert.equal(
    deliveryProgress(undefined, {
      ...entry('delivered', '2'),
      week: { status: 'claimed', claimId: '2' },
    }),
    'sending',
  );
});

// 005 AC21 (R30)
test('changes are listed in words, one line each, naming the group', () => {
  const before = { club: group(), old: group() };
  const after = {
    club: group({
      sendDay: 20,
      style: 'weekly',
      days: {
        friday: { slots: ['7-10pm', '10pm-12am'], venue: '', allowAddingOptions: true },
        sunday: { slots: ['5-7pm'], venue: '', allowAddingOptions: false },
      },
      holidays: { enabled: false, slots: ['AM', 'PM'], venue: '' },
    }),
    fresh: group(),
  };
  assert.deepEqual(describeChanges(before, before), []);
  assert.deepEqual(describeChanges(before, after), [
    'club: send day 24 to 20',
    'club: one poll per weekday to one poll per week',
    'club: Friday timings 7-10pm to 7-10pm, 10pm-12am',
    'club: Friday venue Bishan to none',
    'club: Friday members can add options, off to on',
    'club: Sunday added, 5-7pm',
    'club: public holiday poll, on to off',
    'fresh: group added',
    'old: group removed',
  ]);
  const without = { club: group({ days: {} }), old: group() };
  assert.deepEqual(describeChanges(before, without), ['club: Friday removed']);
});
