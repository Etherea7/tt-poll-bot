import { monthKey, nextMonth, parseYearMonth } from './clock.js';
import { formatMonthLabel } from './format.js';

/** @typedef {import('./clock.js').YearMonth} YearMonth */

/**
 * The part of the delivery record these rules read: month, alias, kind.
 * @typedef {Record<string, Record<string, Partial<Record<string, { readonly status: string }>>>>} StatusRecord
 */

/**
 * Whether a group already has any delivery entry for the month. (005 R19)
 *
 * Any entry counts, whatever style produced it. Comparing kinds instead would
 * send a second set of polls whenever a group switched from monthly to weekly
 * after its polls had gone out.
 *
 * @param {StatusRecord} record
 * @param {string} month `YYYY-MM`
 * @param {string} alias
 * @returns {boolean}
 */
export function isSettled(record, month, alias) {
  return Object.keys(record[month]?.[alias] ?? {}).length > 0;
}

/**
 * Whether a group's send day has arrived this month. (005 R17)
 *
 * "On or after" rather than "equal": GitHub may delay or drop a scheduled run,
 * and the next day's run then catches up.
 *
 * @param {string} today `YYYY-MM-DD` in Singapore
 * @param {number} sendDay
 * @returns {boolean}
 */
export function isDue(today, sendDay) {
  return Number(today.slice(8, 10)) >= sendDay;
}

/**
 * @typedef {{
 *   readonly today: string,
 *   readonly record: StatusRecord,
 *   readonly alias: string,
 *   readonly group: { readonly sendDay: number },
 * }} SendQuestion
 */

/**
 * When the daily job next sends a group its polls, and for which month.
 *
 * `due` means the send day has come and nothing has gone out, so the next daily
 * run sends them. (005 R25)
 *
 * @param {SendQuestion} question
 * @returns {{ due: boolean, date: string, month: YearMonth }}
 */
export function nextSend({ today, record, alias, group }) {
  const current = parseYearMonth(today.slice(0, 7));
  const upcoming = nextMonth(current);
  const settled = isSettled(record, monthKey(upcoming), alias);
  const from = settled ? upcoming : current;
  return {
    due: !settled && isDue(today, group.sendDay),
    date: `${monthKey(from)}-${String(group.sendDay).padStart(2, '0')}`,
    month: nextMonth(from),
  };
}

/** @param {YearMonth} month */
const label = ({ year, month }) => formatMonthLabel(year, month);

/**
 * What the owner should know before saving a changed group, if anything. (005 R31)
 * @param {SendQuestion} question
 * @returns {string}
 */
export function saveNotice(question) {
  const { alias, today, record } = question;
  const { due, month } = nextSend(question);
  const upcoming = nextMonth(parseYearMonth(today.slice(0, 7)));
  if (isSettled(record, monthKey(upcoming), alias)) {
    return `${alias}: ${label(upcoming)} polls have already gone out, so this applies from ${label(month)}.`;
  }
  return due
    ? `${alias}: its send day has passed, so ${label(month)} polls go out on the next daily run.`
    : '';
}

/**
 * Why polls cannot be sent right now; empty when they can. (005 R40)
 * @param {{ hasToken: boolean, saved: boolean, changed: boolean, busy: boolean }} state
 * @returns {string}
 */
export function sendBlockedBy({ hasToken, saved, changed, busy }) {
  if (busy) return 'A send is in progress.';
  if (!saved) return 'Save this new group before sending.';
  if (changed) return 'Save or discard your changes to this group before sending.';
  if (!hasToken) return 'Add your GitHub token to send polls.';
  return '';
}

/** @typedef {Partial<Record<string, { readonly status: string, readonly claimId: string }>>} GroupRecord */

/**
 * How far a requested send has come, judged only by the delivery record. (005 R41)
 *
 * Only entries with a claim the record did not hold before count, so a resend
 * is not mistaken for the delivery it repeats.
 *
 * @param {GroupRecord | undefined} before
 * @param {GroupRecord | undefined} after
 * @returns {'waiting' | 'sending' | 'delivered'}
 */
export function deliveryProgress(before, after) {
  const known = new Set(Object.values(before ?? {}).map((entry) => entry?.claimId));
  const fresh = Object.values(after ?? {}).filter((entry) => !known.has(entry?.claimId));
  if (fresh.length === 0) return 'waiting';
  return fresh.every((entry) => entry?.status === 'delivered') ? 'delivered' : 'sending';
}
