import type { Registrations } from './registrations.ts';
import type { TelegramPoll, TelegramPollAnswer, TelegramUpdate } from './telegram.ts';

/** Votes and names outlive their month by this many days. (006 R10) */
export const RETENTION_DAYS = 60;

export interface PollVotes {
  /** Singapore date of the last vote; decides expiry while unregistered. */
  readonly lastVote: string;
  /** Telegram user ID to every option that member currently has selected. */
  readonly votes: Readonly<Record<string, readonly string[]>>;
  /** Options the bot did not write, by persistent ID. (006 R19) */
  readonly added: Readonly<Record<string, string>>;
}

export interface StoredUser {
  readonly firstName: string;
  readonly lastName?: string;
}

/** The single file in the private repository. Never logged, never committed here. */
export interface VoteStore {
  /** The next Telegram update to ask for. */
  readonly offset: number;
  readonly lastUpdate: string | null;
  readonly lastSync: string | null;
  readonly users: Readonly<Record<string, StoredUser>>;
  readonly polls: Readonly<Record<string, PollVotes>>;
}

export const emptyStore = (): VoteStore => ({
  offset: 0,
  lastUpdate: null,
  lastSync: null,
  users: {},
  polls: {},
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isTimestamp = (value: unknown) =>
  value === null || (typeof value === 'string' && !Number.isNaN(Date.parse(value)));
const isUser = (value: unknown) =>
  isObject(value) &&
  typeof value.firstName === 'string' &&
  (value.lastName === undefined || typeof value.lastName === 'string');
const isSelection = (value: unknown) =>
  Array.isArray(value) && value.every((id) => typeof id === 'string');
const isPollVotes = (value: unknown) =>
  isObject(value) &&
  typeof value.lastVote === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value.lastVote) &&
  isObject(value.votes) &&
  Object.values(value.votes).every(isSelection) &&
  isObject(value.added) &&
  Object.values(value.added).every((text) => typeof text === 'string');

/**
 * Damaged votes stop the run rather than being replaced by an empty store.
 *
 * The messages never quote the file: the job's log is public, and JSON.parse
 * puts a piece of its input, here somebody's name, into its own message.
 */
export function parseVoteStore(text: string): VoteStore {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('votes.json is not valid JSON');
  }
  if (
    !isObject(value) ||
    !Number.isSafeInteger(value.offset) ||
    (value.offset as number) < 0 ||
    !isTimestamp(value.lastUpdate) ||
    !isTimestamp(value.lastSync) ||
    !isObject(value.users) ||
    !Object.values(value.users).every(isUser) ||
    !isObject(value.polls) ||
    !Object.values(value.polls).every(isPollVotes)
  ) {
    throw new Error('votes.json is damaged');
  }
  return value as unknown as VoteStore;
}

/** Fold one Telegram update into the store. Repeating an update changes nothing. */
export function applyUpdate(
  store: VoteStore,
  update: TelegramUpdate,
  registrations: Registrations,
  today: string,
): VoteStore {
  if (update.poll_answer) return applyAnswer(store, update.poll_answer, today);
  if (update.poll) return applyPoll(store, update.poll, registrations, today);
  return store;
}

const pollVotes = (store: VoteStore, pollId: string, today: string): PollVotes =>
  store.polls[pollId] ?? { lastVote: today, votes: {}, added: {} };

/** Telegram sends the member's whole selection each time, so replace it. (R5, R6) */
function applyAnswer(store: VoteStore, answer: TelegramPollAnswer, today: string): VoteStore {
  const { poll_id: pollId, user } = answer;
  const chosen = answer.option_persistent_ids ?? [];
  if (chosen.length === 0 && answer.option_ids.length > 0) {
    // Positions shift when members add options, so guessing would move people
    // to the wrong session.
    throw new Error(`poll ${pollId}: Telegram sent a vote without persistent option IDs`);
  }
  // An anonymous admin votes as the group, so there is nobody to list.
  if (!user) return store;

  const poll = pollVotes(store, pollId, today);
  const votes = { ...poll.votes };
  delete votes[user.id];
  if (chosen.length > 0) votes[user.id] = [...chosen];
  const stored: StoredUser = {
    firstName: user.first_name,
    ...(user.last_name ? { lastName: user.last_name } : {}),
  };
  return {
    ...store,
    users: { ...store.users, [user.id]: stored },
    polls: { ...store.polls, [pollId]: { ...poll, lastVote: today, votes } },
  };
}

/** Keep the text of options members added, which no registration knows. (R19) */
function applyPoll(
  store: VoteStore,
  poll: TelegramPoll,
  registrations: Registrations,
  today: string,
): VoteStore {
  const own = new Set(registrations[poll.id]?.options.map((option) => option.id));
  const added = Object.fromEntries(
    poll.options.flatMap(({ persistent_id: id, text }) => (id && !own.has(id) ? [[id, text]] : [])),
  );
  if (!store.polls[poll.id] && Object.keys(added).length === 0) return store;
  return {
    ...store,
    polls: { ...store.polls, [poll.id]: { ...pollVotes(store, poll.id, today), added } },
  };
}

/** Whole days from a `YYYY-MM-DD` date to another; plain calendar arithmetic. */
const daysBetween = (from: string, to: string): number =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

/** @param month `YYYY-MM` */
const lastDayOf = (month: string): string =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);

/** Forget old polls, and every member no remaining vote refers to. (006 R10) */
export function pruneVotes(
  store: VoteStore,
  registrations: Registrations,
  today: string,
): VoteStore {
  const polls = Object.fromEntries(
    Object.entries(store.polls).filter(([pollId, { lastVote }]) => {
      const registered = registrations[pollId];
      const from = registered ? lastDayOf(registered.month) : lastVote;
      return daysBetween(from, today) <= RETENTION_DAYS;
    }),
  );
  const voters = new Set(Object.values(polls).flatMap(({ votes }) => Object.keys(votes)));
  const users = Object.fromEntries(Object.entries(store.users).filter(([id]) => voters.has(id)));
  return { ...store, polls, users };
}
