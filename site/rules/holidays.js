import { monthKey, nextMonth, parseYearMonth } from './clock.js';

/** @typedef {import('./clock.js').YearMonth} YearMonth */
/** @typedef {{ readonly date: string, readonly name: string }} HolidayRow */

/**
 * Holiday dates within the target month, ascending.
 *
 * Both gazetted rows and rows the dataset marks `(Observed)` are included, and
 * neither is derived: MOM publishes the substitute day directly, and it is not
 * always the following Monday. In 2022 Labour Day fell on Sunday 1 May, Monday
 * 2 May was already Hari Raya Puasa, and the substitute was gazetted for
 * Tuesday 3 May.
 *
 * @param {readonly HolidayRow[]} rows
 * @param {number} year
 * @param {number} month
 * @returns {string[]}
 */
export function holidaysInMonth(rows, year, month) {
  const prefix = monthKey({ year, month });
  const dates = rows.filter((row) => row.date.startsWith(prefix)).map((row) => row.date);
  // Two holidays can share a date; a poll option must not appear twice.
  return [...new Set(dates)].sort();
}

/**
 * Whether the rows contain any holiday in the given year.
 * @param {readonly HolidayRow[]} rows
 * @param {number} year
 * @returns {boolean}
 */
export function coversYear(rows, year) {
  return rows.some((row) => row.date.startsWith(`${year}-`));
}

/**
 * Months the owner can send, as `YYYY-MM`: from the current one to the last
 * with holiday data, and always at least the current one. (005 R37)
 *
 * @param {readonly HolidayRow[]} rows
 * @param {string} today `YYYY-MM-DD` in Singapore
 * @returns {string[]}
 */
export function selectableMonths(rows, today) {
  const last = rows.reduce((latest, { date }) => (date > latest ? date : latest), '').slice(0, 7);
  const months = [today.slice(0, 7)];
  for (;;) {
    const next = monthKey(nextMonth(parseYearMonth(/** @type {string} */ (months.at(-1)))));
    if (next > last) return months;
    months.push(next);
  }
}
