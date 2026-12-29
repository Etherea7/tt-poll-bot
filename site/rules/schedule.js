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
