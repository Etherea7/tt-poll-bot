const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Split an ISO date by parsing the string directly rather than via `Date`.
 *
 * `new Date('2026-09-01')` is parsed as UTC midnight, and reading it back with
 * local getters renders 31 Aug for any host west of UTC. Parsing the text
 * sidesteps that class of bug entirely — these values carry no instant, only a
 * calendar date.
 *
 * @param {string} isoDate
 * @returns {{ year: number, month: number, day: number }}
 */
function parseIsoDate(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error(`invalid date "${isoDate}": expected YYYY-MM-DD`);
  }

  const [, yearText = '', monthText = '', dayText = ''] = match;
  const month = Number(monthText);
  if (month < 1 || month > 12) {
    throw new Error(`invalid date "${isoDate}": month must be 01-12`);
  }

  return { year: Number(yearText), month, day: Number(dayText) };
}

/**
 * Render an ISO date as a poll option: day-of-month without a leading zero,
 * then the abbreviated month. `2026-09-06` becomes `6 Sep`. (R37)
 *
 * @param {string} isoDate
 * @returns {string}
 */
export function formatDateOption(isoDate) {
  const { month, day } = parseIsoDate(isoDate);
  return `${day} ${SHORT_MONTHS[month - 1] ?? ''}`;
}

/**
 * Render an ISO date and a time slot as a Saturday poll option, e.g.
 * `6 Sep, 10am-12pm`. (R38)
 *
 * The comma separator is deliberate: the owner's original `<Date>-<Time>`
 * shorthand produced `6 Sep-10-12pm`, where the hyphens are ambiguous.
 *
 * @param {string} isoDate
 * @param {string} slot
 * @returns {string}
 */
export function formatSlotOption(isoDate, slot) {
  return `${formatDateOption(isoDate)}, ${slot}`;
}

/**
 * Render a target month for prose, e.g. `September 2026`.
 * @param {number} year
 * @param {number} month
 * @returns {string}
 */
export function formatMonthLabel(year, month) {
  if (month < 1 || month > 12) {
    throw new Error(`invalid month ${month}: must be 1-12`);
  }
  return `${LONG_MONTHS[month - 1] ?? ''} ${year}`;
}
