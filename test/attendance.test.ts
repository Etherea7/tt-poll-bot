import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attendance, freshness } from '../site/rules/attendance.js';
import type { Registrations } from '../src/registrations.ts';
import type { VoteStore } from '../src/votes.ts';

const session = (id: string, date: string, slot: string) => ({ id, session: { date, slot } });
const registrations: Registrations = {
  sat: {
    alias: 'club',
    month: '2027-02',
    kind: 'saturdays',
    options: [
      session('a', '2027-02-13', '10am-12pm'),
      session('b', '2027-02-13', '7-9pm'),
      session('c', '2027-02-20', '10am-12pm'),
      { id: 'no', session: null },
    ],
  },
  other: {
    alias: 'main',
    month: '2027-02',
    kind: 'fridays',
    options: [session('z', '2027-02-05', '7pm')],
  },
};
const user = (firstName: string, lastName?: string) => ({
  firstName,
  ...(lastName ? { lastName } : {}),
});
const store = (votes: Record<string, string[]>, added: Record<string, string> = {}): VoteStore => ({
  offset: 1,
  lastUpdate: null,
  lastSync: '2027-02-01T00:00:00.000Z',
  users: { 1: user('Ann', 'Tan'), 2: user('Ann', 'Lee'), 3: user('Bob', 'Ong'), 4: user('Cy') },
  polls: {
    sat: { lastVote: '2027-02-01', votes, added },
    other: { lastVote: '2027-02-01', votes: { 4: ['z'] }, added: {} },
  },
});
const view = (votes: Record<string, string[]>, added?: Record<string, string>) =>
  attendance({ registrations, store: store(votes, added), alias: 'club', month: '2027-02' });

// 006 AC10 (R16-R18)
test('a day counts different people, and each timing lists its own', () => {
  const { days, cannot } = view({ 1: ['a', 'b'], 3: ['b'], 4: ['no'] });
  assert.deepEqual(days['2027-02-13'], {
    people: 2,
    slots: [
      { slot: '10am-12pm', names: ['Ann'] },
      { slot: '7-9pm', names: ['Ann', 'Bob'] },
    ],
  });
  assert.deepEqual(days['2027-02-20'], { people: 0, slots: [{ slot: '10am-12pm', names: [] }] });
  assert.equal(days['2027-02-05'], undefined, 'other groups stay out');
  assert.deepEqual(cannot, [{ kind: 'saturdays', names: ['Cy'] }]);
});

// 006 AC11 (R19, R20)
test('member-added options stay apart and shared first names get an initial', () => {
  const { days, added } = view({ 1: ['a', 'x'], 2: ['a'], 3: ['y'] }, { x: 'late supper' });
  assert.equal(days['2027-02-13']?.people, 2);
  assert.deepEqual(days['2027-02-13']?.slots[0]?.names, ['Ann L.', 'Ann T.']);
  assert.deepEqual(added, [
    { text: 'late supper', names: ['Ann T.'] },
    { text: 'an option added by a member', names: ['Bob'] },
  ]);
});

test('names that still match after an initial are shown in full', () => {
  const base = store({ 1: ['a'], 2: ['a'], 4: ['a'] });
  const twins = {
    ...base,
    users: { 1: user('Ann', 'Tan'), 2: user('Ann', 'Teo'), 4: user('Ann') },
  };
  const { days } = attendance({ registrations, store: twins, alias: 'club', month: '2027-02' });
  assert.deepEqual(days['2027-02-13']?.slots[0]?.names, ['Ann', 'Ann Tan', 'Ann Teo']);
});

// A resend in another style leaves two polls offering the same session.
test('one session offered by two polls counts each person once', () => {
  const week = {
    alias: 'club',
    month: '2027-02',
    kind: 'week-2',
    options: [session('w', '2027-02-13', '7-9pm')],
  };
  const base = store({ 1: ['b'] });
  const both = {
    ...base,
    polls: {
      ...base.polls,
      week: { lastVote: '2027-02-01', votes: { 1: ['w'], 3: ['w'] }, added: {} },
    },
  };
  const { days } = attendance({
    registrations: { ...registrations, week },
    store: both,
    alias: 'club',
    month: '2027-02',
  });
  assert.equal(days['2027-02-13']?.people, 2);
  assert.deepEqual(
    days['2027-02-13']?.slots.map((slot) => slot.names),
    [[], ['Ann', 'Bob']],
  );
});

// 006 AC12 (R22): no polls is not the same as nobody coming.
test('a month without registered polls says so instead of showing zeros', () => {
  const at = (month: string) =>
    attendance({ registrations, store: store({}), alias: 'club', month });
  assert.equal(at('2027-02').registered, true);
  assert.deepEqual(at('2027-03'), { registered: false, days: {}, cannot: [], added: [] });
});

// 006 AC12 (R21)
test('votes older than a day are flagged as stale', () => {
  const now = new Date('2027-02-02T00:00:00Z');
  assert.deepEqual(freshness('2027-02-01T23:48:00Z', now), {
    stale: false,
    text: '12 minutes ago',
  });
  assert.deepEqual(freshness('2027-02-01T22:00:00Z', now), { stale: false, text: '2 hours ago' });
  assert.equal(freshness('2027-02-01T00:00:00Z', now).stale, false);
  assert.deepEqual(freshness('2027-01-30T00:00:00Z', now), { stale: true, text: '3 days ago' });
  assert.deepEqual(freshness(null, now), { stale: true, text: 'never' });
});
