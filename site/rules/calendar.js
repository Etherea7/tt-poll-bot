/** @typedef {'monday'|'tuesday'|'wednesday'|'thursday'|'friday'|'saturday'|'sunday'} Weekday */

/**
 * Monday first, matching how the owner's weeks run.
 * @type {readonly Weekday[]}
 */
export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

/**
 * One date of a month, as `YYYY-MM-DD`, with its weekday and which
 * Monday-to-Sunday week of that month it falls in (1-based).
 * @typedef {{ readonly date: string, readonly weekday: Weekday, readonly week: number }} MonthDay
 */

/**
 * Every date in the given month, ascending. `month` is 1-based.
 *
 * Pure calendar arithmetic: carries no time-zone meaning.
 *
 * Every date is constructed and read in UTC. A local-time `new Date(y, m, d)`
 * would render as the previous day for any host west of UTC, silently shifting
 * every poll option by one day. The only time-zone-sensitive question in this
 * project is "what is today's date in Singapore", and it is answered elsewhere.
 *
 * Weeks are cut at the month's edges, so no date belongs to two months' polls.
 *
 * @param {number} year
 * @param {number} month
 * @returns {MonthDay[]}
 */
export function daysIn(year, month) {
  // Day 0 of the following month is the last day of this one, which also
  // handles leap Februaries without a special case.
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  /** @type {MonthDay[]} */
  const days = [];
  let week = 1;

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(Date.UTC(year, month - 1, day));
    // `getUTCDay()` counts from Sunday; shift so Monday is 0.
    const index = (date.getUTCDay() + 6) % 7;
    if (index === 0 && day > 1) week += 1;
    days.push({
      date: date.toISOString().slice(0, 10),
      weekday: /** @type {Weekday} */ (WEEKDAYS[index]),
      week,
    });
  }

  return days;
}

/**
 * Every date in the month falling on `weekday`, ascending.
 * @param {number} year
 * @param {number} month
 * @param {Weekday} weekday
 * @returns {string[]}
 */
export function weekdayDates(year, month, weekday) {
  return daysIn(year, month)
    .filter((day) => day.weekday === weekday)
    .map((day) => day.date);
}
