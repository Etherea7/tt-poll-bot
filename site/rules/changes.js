import { WEEKDAYS } from './calendar.js';
import { weekdayName } from './polls.js';

/** @typedef {import('./settings.js').Settings} Settings */
/** @typedef {import('./settings.js').GroupSettings} GroupSettings */
/** @typedef {import('./settings.js').DaySettings} DaySettings */

const STYLES = { monthly: 'one poll per weekday', weekly: 'one poll per week' };

const onOff = (/** @type {boolean} */ value) => (value ? 'on' : 'off');

/**
 * What a save would change, in words the owner can check. (005 R30)
 * @param {Settings} before
 * @param {Settings} after
 * @returns {string[]}
 */
export function describeChanges(before, after) {
  const aliases = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return aliases.flatMap((alias) => {
    const from = before[alias];
    const to = after[alias];
    if (!to) return [`${alias}: group removed`];
    if (!from) return [`${alias}: group added`];
    return groupChanges(from, to).map((change) => `${alias}: ${change}`);
  });
}

/**
 * @param {GroupSettings} from
 * @param {GroupSettings} to
 */
function groupChanges(from, to) {
  const changes = [];
  if (from.sendDay !== to.sendDay) changes.push(`send day ${from.sendDay} to ${to.sendDay}`);
  if (from.style !== to.style) changes.push(`${STYLES[from.style]} to ${STYLES[to.style]}`);

  for (const weekday of WEEKDAYS) {
    const name = weekdayName(weekday);
    const was = from.days[weekday];
    const is = to.days[weekday];
    if (was && !is) changes.push(`${name} removed`);
    if (!was && is) changes.push(`${name} added, ${is.slots.join(', ')}`);
    if (!was || !is) continue;
    changes.push(...detailChanges(name, was, is));
    if (was.allowAddingOptions !== is.allowAddingOptions) {
      changes.push(
        `${name} members can add options, ${onOff(was.allowAddingOptions)} to ${onOff(is.allowAddingOptions)}`,
      );
    }
  }

  if (from.holidays.enabled !== to.holidays.enabled) {
    changes.push(
      `public holiday poll, ${onOff(from.holidays.enabled)} to ${onOff(to.holidays.enabled)}`,
    );
  }
  changes.push(...detailChanges('public holiday', from.holidays, to.holidays));
  return changes;
}

/**
 * @param {string} name
 * @param {{ slots: string[], venue: string }} was
 * @param {{ slots: string[], venue: string }} is
 */
function detailChanges(name, was, is) {
  const changes = [];
  const [before, after] = [was.slots.join(', '), is.slots.join(', ')];
  if (before !== after) changes.push(`${name} timings ${before} to ${after}`);
  if (was.venue !== is.venue) {
    changes.push(`${name} venue ${was.venue || 'none'} to ${is.venue || 'none'}`);
  }
  return changes;
}
