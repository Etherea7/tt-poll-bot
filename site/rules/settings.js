import { WEEKDAYS } from './calendar.js';
import { formatSlotOption } from './format.js';
import {
  datedQuestion,
  MAX_OPTION_LENGTH,
  MAX_POLL_OPTIONS,
  MAX_QUESTION_LENGTH,
  weekdayName,
  weeklyOption,
} from './polls.js';

/** @typedef {import('./calendar.js').Weekday} Weekday */

/**
 * One polled weekday. `allowAddingOptions` applies to monthly polls only.
 * @typedef {{ slots: string[], venue: string, allowAddingOptions: boolean }} DaySettings
 */

/** @typedef {{ enabled: boolean, slots: string[], venue: string }} HolidaySettings */

/**
 * What one Telegram group receives, and when.
 * @typedef {{
 *   sendDay: number,
 *   style: 'monthly' | 'weekly',
 *   days: Partial<Record<Weekday, DaySettings>>,
 *   holidays: HolidaySettings,
 * }} GroupSettings
 */

/** @typedef {Record<string, GroupSettings>} Settings */

export const ALIAS = /^[a-z][a-z0-9-]{0,31}$/;

/** `cmi` always takes one option. */
const SESSION_OPTIONS = MAX_POLL_OPTIONS - 1;

/** Any weekday can fall five times in a month, and 5 x 2 + `cmi` is 11. */
export const MAX_MONTHLY_SLOTS = 2;

/** The busiest month on record has five holidays, so the same sum applies. */
export const MAX_HOLIDAY_SLOTS = 2;

/** A weekly poll offers each selected day once. */
export const MAX_WEEKLY_SLOTS = SESSION_OPTIONS;

/** A date whose rendering is as long as any date's. */
const LONGEST_DATE = '2027-09-30';

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Everything wrong with a settings file, in words the owner can act on.
 * An empty list means the settings are safe to save and to send. (005 R13-R15)
 *
 * @param {unknown} value
 * @returns {string[]}
 */
export function settingsProblems(value) {
  if (!isObject(value)) return ['settings must be an object of group names'];
  return Object.entries(value).flatMap(([alias, group]) => {
    if (!ALIAS.test(alias)) {
      return [
        `"${alias}" is not a valid group name: use up to 32 lowercase letters, digits and hyphens, starting with a letter`,
      ];
    }
    return groupProblems(group).map((problem) => `${alias}: ${problem}`);
  });
}

/**
 * @param {Record<string, unknown>} value
 * @param {readonly string[]} allowed
 * @param {string} where
 * @returns {string[]}
 */
function unknownFields(value, allowed, where) {
  // A misspelt field would otherwise be ignored and quietly change what is sent.
  return Object.keys(value)
    .filter((key) => !allowed.includes(key))
    .map((key) => `${where} has an unknown field "${key}"`);
}

/**
 * @param {unknown} group
 * @returns {string[]}
 */
function groupProblems(group) {
  if (!isObject(group)) return ['settings must be an object'];
  const { sendDay, style, days, holidays } = group;
  const problems = unknownFields(group, ['sendDay', 'style', 'days', 'holidays'], 'the group');

  if (!Number.isInteger(sendDay) || Number(sendDay) < 1 || Number(sendDay) > 28) {
    problems.push('the send day must be a whole number from 1 to 28');
  }
  if (style !== 'monthly' && style !== 'weekly') {
    problems.push('the style must be "monthly" or "weekly"');
  }
  if (!isObject(days)) return [...problems, 'the days must be an object'];
  if (!isObject(holidays)) return [...problems, 'the holiday settings must be an object'];

  problems.push(...unknownFields(days, WEEKDAYS, 'the list of days'));

  let weeklySlots = 0;
  for (const weekday of WEEKDAYS) {
    const day = days[weekday];
    if (day === undefined) continue;
    const label = weekdayName(weekday);
    const found = dayProblems(day, label, ['slots', 'venue', 'allowAddingOptions']);
    if (isObject(day) && typeof day.allowAddingOptions !== 'boolean') {
      found.push(`${label} must say whether members can add options`);
    }
    problems.push(...found);
    if (found.length > 0) continue;

    const { slots, venue } = /** @type {DaySettings} */ (day);
    weeklySlots += slots.length;
    if (style === 'weekly') {
      problems.push(
        ...lengthProblems(
          label,
          '',
          slots.map((slot) => weeklyOption(weekday, LONGEST_DATE, slot, venue)),
        ),
      );
    } else {
      problems.push(...datedProblems(label, label, { slots, venue }, MAX_MONTHLY_SLOTS));
    }
  }
  if (style === 'weekly' && weeklySlots > MAX_WEEKLY_SLOTS) {
    problems.push(
      `the weekly poll has ${weeklySlots} timings across its days, but at most ${MAX_WEEKLY_SLOTS} fit. Remove a timing or leave out a day`,
    );
  }

  const holidayFields = dayProblems(holidays, 'Public holidays', ['enabled', 'slots', 'venue']);
  if (typeof holidays.enabled !== 'boolean') {
    holidayFields.push('Public holidays must be switched on or off');
  }
  problems.push(...holidayFields);
  if (holidayFields.length === 0) {
    const day = /** @type {HolidaySettings} */ (/** @type {unknown} */ (holidays));
    problems.push(...datedProblems('Public holidays', 'Public Holiday', day, MAX_HOLIDAY_SLOTS));
  }

  if (Object.keys(days).length === 0 && holidays.enabled === false) {
    problems.push('nothing is selected. Choose at least one day or turn on public holidays');
  }
  return problems;
}

/**
 * Shape checks shared by weekdays and holidays.
 * @param {unknown} day
 * @param {string} label
 * @param {readonly string[]} fields
 * @returns {string[]}
 */
function dayProblems(day, label, fields) {
  if (!isObject(day)) return [`${label} must be an object`];
  const problems = unknownFields(day, fields, label);
  const { slots, venue } = day;

  if (typeof venue !== 'string' || venue !== venue.trim()) {
    problems.push(`${label} has an invalid venue: remove spaces at either end`);
  }
  if (!Array.isArray(slots) || slots.length === 0) {
    return [...problems, `${label} needs at least one timing`];
  }
  if (slots.some((slot) => typeof slot !== 'string' || slot.trim() === '')) {
    problems.push(`${label} has an empty timing`);
  } else if (slots.some((slot) => slot !== slot.trim())) {
    problems.push(`${label} has a timing with spaces at either end`);
  } else if (new Set(slots).size !== slots.length) {
    problems.push(`${label} repeats a timing`);
  }
  return problems;
}

/**
 * Limits for a poll that lists several dates of one kind.
 * @param {string} label
 * @param {string} questionLabel
 * @param {{ slots: string[], venue: string }} day
 * @param {number} maximum
 * @returns {string[]}
 */
function datedProblems(label, questionLabel, day, maximum) {
  const problems = [];
  if (day.slots.length > maximum) {
    problems.push(
      `${label} has ${day.slots.length} timings, but at most ${maximum} fit when a month has five of them. Remove a timing`,
    );
  }
  problems.push(
    ...lengthProblems(
      label,
      datedQuestion(questionLabel, day),
      day.slots.map((slot) => formatSlotOption(LONGEST_DATE, slot)),
    ),
  );
  return problems;
}

/**
 * @param {string} label
 * @param {string} question
 * @param {readonly string[]} options
 * @returns {string[]}
 */
function lengthProblems(label, question, options) {
  const problems = [];
  if (question.length > MAX_QUESTION_LENGTH) {
    problems.push(
      `the ${label} question is ${question.length} characters, but at most ${MAX_QUESTION_LENGTH} fit. Shorten the venue`,
    );
  }
  const longest = Math.max(...options.map((option) => option.length));
  if (longest > MAX_OPTION_LENGTH) {
    problems.push(
      `a ${label} option is ${longest} characters, but at most ${MAX_OPTION_LENGTH} fit. Shorten the venue or timing`,
    );
  }
  return problems;
}

/**
 * Accept a settings file or throw with every problem found.
 * @param {unknown} value
 * @returns {Settings}
 */
export function parseSettings(value) {
  const problems = settingsProblems(value);
  if (problems.length > 0) throw new Error(`invalid settings: ${problems.join('; ')}`);
  return /** @type {Settings} */ (value);
}

/**
 * Starting point for a group added in the dashboard.
 * @returns {GroupSettings}
 */
export function defaultGroup() {
  return {
    sendDay: 24,
    style: 'monthly',
    days: { friday: { slots: ['7-10pm'], venue: '', allowAddingOptions: false } },
    holidays: { enabled: true, slots: ['AM', 'PM'], venue: '' },
  };
}
