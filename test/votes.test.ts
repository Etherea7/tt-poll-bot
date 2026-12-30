import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Registrations } from '../src/registrations.ts';
import type { TelegramUpdate } from '../src/telegram.ts';
import type { VoteStore } from '../src/votes.ts';
import { applyUpdate, emptyStore, parseVoteStore, pruneVotes } from '../src/votes.ts';

const TODAY = '2027-02-01';
const REGISTERED: Registrations = {
  p1: {
    alias: 'test',
    month: '2027-02',
    kind: 'saturdays',
    options: [
      { id: 'a', session: { date: '2027-02-13', slot: '10am-12pm' } },
      { id: 'b', session: { date: '2027-02-13', slot: '7-9pm' } },
      { id: 'c', session: null },
    ],
  },
};
const ANN = { id: 7, first_name: 'Ann', last_name: 'Tan' };

const answer = (
  ids: readonly string[] | undefined,
  over: { poll?: string; positions?: number[]; user?: typeof ANN | undefined } = {},
): TelegramUpdate => ({
  update_id: 1,
  poll_answer: {
    poll_id: over.poll ?? 'p1',
    ...('user' in over ? {} : { user: ANN }),
    option_ids: over.positions ?? (ids ?? []).map((_, index) => index),
    ...(ids ? { option_persistent_ids: ids } : {}),
  },
});
const after = (store: VoteStore, ...updates: TelegramUpdate[]) =>
  updates.reduce((current, update) => applyUpdate(current, update, REGISTERED, TODAY), store);

// AC4 (R5, R6)
test('an answer replaces the whole previous selection, and an empty one removes the member', () => {
  const both = after(emptyStore(), answer(['a', 'b']));
  assert.deepEqual(both.polls.p1?.votes, { 7: ['a', 'b'] });
  assert.deepEqual(both.users, { 7: { firstName: 'Ann', lastName: 'Tan' } });
  assert.deepEqual(after(both, answer(['b'])).polls.p1?.votes, { 7: ['b'] });
  assert.deepEqual(after(both, answer([])).polls.p1?.votes, {});
  // Telegram may omit the empty list altogether.
  assert.deepEqual(after(both, answer(undefined)).polls.p1?.votes, {});
});

test('an answer naming options only by position is refused', () => {
  assert.throws(() => after(emptyStore(), answer(undefined, { positions: [1] })), /persistent/);
});

test('a vote with no user behind it is skipped', () => {
  assert.deepEqual(after(emptyStore(), answer(['a'], { user: undefined })).polls, {});
});

// AC5 (R7)
test('a vote for a poll that is not registered yet is kept', () => {
  const store = after(emptyStore(), answer(['z'], { poll: 'p9' }));
  assert.deepEqual(store.polls.p9, { lastVote: TODAY, votes: { 7: ['z'] }, added: {} });
});

// R19: only options the bot did not write are member-added.
test('options added by members are kept apart and forgotten once removed', () => {
  const options = [
    { persistent_id: 'a', text: '13 Feb, 10am-12pm' },
    { persistent_id: 'b', text: '13 Feb, 7-9pm' },
    { persistent_id: 'c', text: 'cmi' },
  ];
  const extra = { persistent_id: 'x', text: 'late supper' };
  const poll = (list: typeof options): TelegramUpdate => ({
    update_id: 2,
    poll: { id: 'p1', options: list },
  });
  assert.deepEqual(after(emptyStore(), poll(options)).polls, {});
  const voted = after(emptyStore(), answer(['x']), poll([...options, extra]));
  assert.deepEqual(voted.polls.p1?.added, { x: 'late supper' });
  assert.deepEqual(voted.polls.p1?.votes, { 7: ['x'] });
  assert.deepEqual(after(voted, poll(options)).polls.p1?.added, {});
});

// AC7 (R10): February 2027 ends on the 28th; day 60 after it is 29 April.
test('votes go 60 days after their month, taking unreferenced names with them', () => {
  const store = after(emptyStore(), answer(['a']));
  assert.deepEqual(pruneVotes(store, REGISTERED, '2027-04-29'), store);
  const gone = pruneVotes(store, REGISTERED, '2027-04-30');
  assert.deepEqual([gone.polls, gone.users], [{}, {}]);

  const bob = {
    update_id: 3,
    poll_answer: {
      poll_id: 'p9',
      user: { id: 8, first_name: 'Bob' },
      option_ids: [0],
      option_persistent_ids: ['z'],
    },
  };
  const mixed = pruneVotes(after(store, bob), {}, '2027-04-02');
  assert.deepEqual(Object.keys(mixed.users), ['7', '8'], 'day 60 after an unregistered vote');
  assert.deepEqual(pruneVotes(mixed, {}, '2027-04-03').users, {});
  assert.deepEqual(Object.keys(pruneVotes(mixed, REGISTERED, '2027-04-03').users), ['7']);
});

test('a member who withdraws every vote is forgotten', () => {
  const store = after(emptyStore(), answer(['a']), answer([]));
  assert.deepEqual(pruneVotes(store, REGISTERED, TODAY).users, {});
});

test('a store survives a round trip and a damaged one stops without quoting itself', () => {
  const store = after(emptyStore(), answer(['a']));
  assert.deepEqual(parseVoteStore(JSON.stringify(store)), store);
  for (const damaged of [
    '{"users":{"7":{"firstName":"Ann"}',
    '[]',
    JSON.stringify({ ...store, offset: -1 }),
    JSON.stringify({ ...store, users: { 7: { first: 'Ann' } } }),
    JSON.stringify({ ...store, polls: { p1: { votes: { 7: 'Ann' } } } }),
  ]) {
    assert.throws(
      () => parseVoteStore(damaged),
      (error: Error) => /votes\.json/.test(error.message) && !/Ann/.test(error.message),
    );
  }
});
