import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { GroupSettings } from '../site/rules/settings.js';
import { defaultGroup, parseSettings, settingsProblems } from '../site/rules/settings.js';

const slots = (count: number) => Array.from({ length: count }, (_, index) => `${index + 1}pm`);
const day = (count = 1) => ({ slots: slots(count), venue: '', allowAddingOptions: false });
const group = (over: Partial<GroupSettings> = {}): GroupSettings => ({
  sendDay: 25,
  style: 'monthly',
  days: { friday: day() },
  holidays: { enabled: true, slots: ['AM', 'PM'], venue: '' },
  ...over,
});
const problems = (over: Partial<GroupSettings>) => settingsProblems({ club: group(over) });

// 005 AC1 (R1, R2)
test('the committed settings are valid and hold no chat id or token', () => {
  const text = readFileSync('settings/groups.json', 'utf8');
  const settings = parseSettings(JSON.parse(text));
  // Not an exact list: the owner adds groups without touching the tests.
  assert.ok(Object.keys(settings).includes('main'));
  assert.doesNotMatch(text, /-\d{5,}|\d{6,}:[\w-]{20,}/);
});

// 005 AC9 (R13, R15): the exact boundaries, and a message naming every fact.
test('monthly weekdays fit two timings and no more', () => {
  assert.deepEqual(problems({ days: { saturday: day(2) } }), []);
  const [message = ''] = problems({ days: { saturday: day(3) } });
  for (const part of [/club/, /Saturday/, /3/, /at most 2/]) assert.match(message, part);
});

test('a weekly group fits eleven timings across its days and no more', () => {
  const week = { monday: day(3), friday: day(4), saturday: day(4) };
  assert.deepEqual(problems({ style: 'weekly', days: week }), []);
  const [message = ''] = problems({ style: 'weekly', days: { ...week, sunday: day(1) } });
  for (const part of [/club/, /weekly/, /12/, /at most 11/]) assert.match(message, part);
});

test('a holiday poll fits two timings and no more', () => {
  const holidays = (count: number) => ({ enabled: true, slots: slots(count), venue: '' });
  assert.deepEqual(problems({ holidays: holidays(2) }), []);
  const [message = ''] = problems({ holidays: holidays(3) });
  for (const part of [/club/, /[Hh]oliday/, /3/, /at most 2/]) assert.match(message, part);
});

// 005 AC10 (R14)
test('unusable text and empty selections are rejected', () => {
  const friday = (over: object) => problems({ days: { friday: { ...day(), ...over } } });
  assert.match(friday({ venue: 'x'.repeat(290) }).join(), /300/);
  assert.match(
    problems({
      style: 'weekly',
      days: { friday: { ...day(), slots: ['x'.repeat(95)] } },
    }).join(),
    /100/,
  );
  assert.match(friday({ slots: ['7pm', ' '] }).join(), /empty/);
  assert.match(friday({ slots: ['7pm', '7pm'] }).join(), /repeat/);
  assert.match(friday({ slots: [] }).join(), /at least one/);
  assert.match(
    problems({ days: {}, holidays: { enabled: false, slots: ['AM'], venue: '' } }).join(),
    /nothing/i,
  );
  assert.deepEqual(problems({ days: {} }), []); // holidays alone are a valid choice
});

test('malformed settings are rejected rather than guessed at', () => {
  assert.notDeepEqual(settingsProblems([]), []);
  assert.notDeepEqual(settingsProblems({ 'Bad Alias': group() }), []);
  for (const sendDay of [0, 29, 1.5, '25']) {
    assert.match(problems({ sendDay: sendDay as number }).join(), /send day/i, String(sendDay));
  }
  assert.match(problems({ style: 'daily' as 'weekly' }).join(), /style/i);
  assert.match(settingsProblems({ club: { ...group(), sendDya: 3 } }).join(), /sendDya/);
  assert.match(problems({ days: { fridya: day() } as never }).join(), /fridya/);
  assert.throws(() => parseSettings({ club: group({ sendDay: 40 }) }), /club/);
});

test('a new group starts valid and sends about a week before the month', () => {
  const created = defaultGroup();
  assert.deepEqual(settingsProblems({ club: created }), []);
  assert.equal(created.sendDay, 24);
});
