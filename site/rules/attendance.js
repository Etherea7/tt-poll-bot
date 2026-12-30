/** @typedef {import('../../src/registrations.ts').Registrations} Registrations */
/** @typedef {import('../../src/votes.ts').VoteStore} VoteStore */
/** @typedef {import('../../src/votes.ts').StoredUser} StoredUser */

/**
 * `people` counts each person once, however many of the day's timings they chose.
 * @typedef {{ people: number, slots: { slot: string, names: string[] }[] }} DayAttendance
 */

/**
 * @typedef {{
 *   registered: boolean,
 *   days: Record<string, DayAttendance>,
 *   cannot: { kind: string, names: string[] }[],
 *   added: { text: string, names: string[] }[],
 * }} Attendance
 */

/** The bot cannot always learn what a member typed. */
const UNNAMED_OPTION = 'an option added by a member';

/**
 * Who can come on each day of a group's month. (006 R16-R20, R22)
 *
 * @param {{
 *   registrations: Registrations,
 *   store: VoteStore,
 *   alias: string,
 *   month: string,
 * }} input
 * @returns {Attendance}
 */
export function attendance({ registrations, store, alias, month }) {
  const ofGroup = Object.entries(registrations).filter(([, poll]) => poll.alias === alias);
  const polls = ofGroup.filter(([, poll]) => poll.month === month);
  const votesFor = (/** @type {string} */ pollId) =>
    Object.entries(store.polls[pollId]?.votes ?? {});

  // Named across all of the group's months, so nobody's label changes with the
  // month on screen.
  const nameOf = displayNames(
    new Set(ofGroup.flatMap(([pollId]) => votesFor(pollId).map(([userId]) => userId))),
    store.users,
  );
  const names = (/** @type {Iterable<string>} */ userIds) =>
    [...userIds].map(nameOf).sort((a, b) => a.localeCompare(b));

  /** @type {Map<string, Map<string, Set<string>>>} date, then slot, to voters */
  const days = new Map();
  const cannot = [];
  const added = [];

  for (const [pollId, poll] of polls) {
    const votes = votesFor(pollId);
    const choosing = (/** @type {string} */ optionId) =>
      votes.flatMap(([userId, chosen]) => (chosen.includes(optionId) ? [userId] : []));

    for (const { id, session } of poll.options) {
      const voters = choosing(id);
      if (session === null) {
        if (voters.length > 0) cannot.push({ kind: poll.kind, names: names(voters) });
        continue;
      }
      const slots = days.get(session.date) ?? new Map();
      days.set(session.date, slots);
      // Two polls can offer the same session after a resend in another style.
      slots.set(session.slot, new Set([...(slots.get(session.slot) ?? []), ...voters]));
    }

    const own = new Set(poll.options.map((option) => option.id));
    const texts = store.polls[pollId]?.added ?? {};
    const others = new Set([...Object.keys(texts), ...votes.flatMap(([, chosen]) => chosen)]);
    for (const id of others) {
      if (own.has(id)) continue;
      added.push({ text: texts[id] ?? UNNAMED_OPTION, names: names(choosing(id)) });
    }
  }

  return {
    registered: polls.length > 0,
    days: Object.fromEntries(
      [...days].map(([date, slots]) => [
        date,
        {
          people: new Set([...slots.values()].flatMap((voters) => [...voters])).size,
          slots: [...slots].map(([slot, voters]) => ({ slot, names: names(voters) })),
        },
      ]),
    ),
    cannot,
    added,
  };
}

/**
 * First names, lengthened only for people who would otherwise look alike. (006 R20)
 * @param {ReadonlySet<string>} userIds
 * @param {Readonly<Record<string, StoredUser>>} users
 * @returns {(userId: string) => string}
 */
function displayNames(userIds, users) {
  const forms = (/** @type {string} */ userId) => {
    const { firstName = 'Unknown', lastName = '' } = users[userId] ?? {};
    return lastName
      ? [firstName, `${firstName} ${[...lastName][0]}.`, `${firstName} ${lastName}`]
      : [firstName, firstName, firstName];
  };
  /** @type {Map<string, number>[]} how many people share each form, per length */
  const shared = [new Map(), new Map(), new Map()];
  for (const userId of userIds) {
    forms(userId).forEach((form, length) => {
      const counts = shared[length];
      counts?.set(form, (counts.get(form) ?? 0) + 1);
    });
  }
  return (userId) => {
    const options = forms(userId);
    return options.find((form, length) => shared[length]?.get(form) === 1) ?? options[2] ?? '';
  };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * How old the votes are, and whether that is a problem. (006 R21)
 * @param {string | null} lastSync
 * @param {Date} now
 * @returns {{ stale: boolean, text: string }}
 */
export function freshness(lastSync, now) {
  if (lastSync === null) return { stale: true, text: 'never' };
  const age = Math.max(0, now.getTime() - Date.parse(lastSync));
  const [count, unit] =
    age < HOUR
      ? [Math.floor(age / MINUTE), 'minute']
      : age < 2 * DAY
        ? [Math.floor(age / HOUR), 'hour']
        : [Math.floor(age / DAY), 'day'];
  return { stale: age > DAY, text: `${count} ${unit}${count === 1 ? '' : 's'} ago` };
}
