import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { GroupSettings, Settings } from '../site/rules/settings.js';
import { parseConfig } from '../src/config.ts';
import type { HolidayRow } from '../src/holidays.ts';
import { loadRegistrations } from '../src/registrations.ts';
import { run } from '../src/run.ts';

const SNAPSHOT: HolidayRow[] = [
  { date: '2026-11-08', name: 'Deepavali' },
  { date: '2026-11-09', name: 'Deepavali (Observed)' },
  { date: '2027-01-01', name: 'New Year’s Day' },
  { date: '2027-03-10', name: 'Hari Raya Puasa' },
];
const OCT_25 = new Date('2026-10-25T01:17:00Z'); // targets 2026-11

const group = (over: Partial<GroupSettings> = {}): GroupSettings => ({
  sendDay: 25,
  style: 'monthly',
  days: {
    friday: { slots: ['7-10pm'], venue: '', allowAddingOptions: false },
    saturday: { slots: ['10am-12pm', '7-9pm'], venue: '', allowAddingOptions: true },
    sunday: { slots: ['5-7pm'], venue: '', allowAddingOptions: false },
  },
  holidays: { enabled: true, slots: ['AM', 'PM'], venue: '' },
  ...over,
});
const NO_HOLIDAYS = { enabled: false, slots: ['AM', 'PM'], venue: '' };
const BOTH: Settings = { test: group(), club: group() };

interface Call {
  readonly method: string;
  readonly chatId: string;
  readonly question: string;
  readonly options: readonly { readonly text: string }[];
}

let lastPollId = 0;
/** Telegram's reply to a send: polls come back with an ID for every option. */
const accepted = (call: Call): Response => {
  const id = String(++lastPollId);
  const options = call.options.map(({ text }, index) => ({
    text,
    persistent_id: `${id}-${index}`,
  }));
  const result = call.method === 'sendPoll' ? { message_id: 1, poll: { id, options } } : {};
  return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
};

/** One isolated repository state; `at` and `settings` can change between steps. */
function world(options: { settings?: Settings; destinations?: string; now?: Date } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ttrun-'));
  const deliveryPath = join(dir, 'delivered.json');
  const registrationsPath = join(dir, 'registrations.json');
  const calls: Call[] = [];
  const state = {
    now: options.now ?? OCT_25,
    settings: options.settings ?? BOTH,
    holidayFetches: 0,
    respond: accepted as (call: Call) => Response | Promise<Response>,
  };
  const env = {
    TELEGRAM_BOT_TOKEN: '123:FAKE',
    TELEGRAM_DESTINATIONS: options.destinations ?? 'test=-1001,club=-1002',
  };
  const telegramFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      chat_id: string;
      question?: string;
      options?: { text: string }[];
    };
    const call = {
      method: String(input).split('/').pop() ?? '',
      chatId: body.chat_id,
      question: body.question ?? '',
      options: body.options ?? [],
    };
    calls.push(call);
    return state.respond(call);
  }) as unknown as typeof fetch;
  const holidayFetch = (async () => {
    state.holidayFetches += 1;
    return new Response('', { status: 503 });
  }) as unknown as typeof fetch;

  const invoke = (args: readonly string[]) =>
    run(parseConfig(env, args), {
      now: state.now,
      snapshot: SNAPSHOT,
      settings: state.settings,
      deliveryPath,
      registrationsPath,
      outboxPath: join(dir, 'outbox.json'),
      holidayFetchImpl: holidayFetch,
      telegram: { fetchImpl: telegramFetch },
    });

  return {
    state,
    calls,
    deliveryPath,
    registrationsPath,
    record: () =>
      (existsSync(deliveryPath) ? JSON.parse(readFileSync(deliveryPath, 'utf8')) : {}) as Record<
        string,
        Record<string, Record<string, { status: string; claimId: string }>>
      >,
    preview: (...args: string[]) => invoke(['--preview', ...args]),
    prepare: (claim: string, ...args: string[]) => invoke(['--prepare', '--claim', claim, ...args]),
    live: (claim: string) => invoke(['--live', '--claim', claim]),
  };
}
const reject = () => new Response(JSON.stringify({ ok: false }), { status: 403 });

test('prepare claims everything before transport and live sends exactly those claims', async () => {
  const w = world();
  const prepared = await w.prepare('run-1');
  assert.equal(prepared.exitCode, 0, prepared.lines.join('\n'));
  assert.equal(w.calls.length, 0);
  assert.deepEqual(Object.keys(w.record()['2026-11']?.test ?? {}).sort(), [
    'fridays',
    'holidays',
    'saturdays',
    'sundays',
  ]);
  assert.doesNotMatch(readFileSync(w.deliveryPath, 'utf8'), /-1001|-1002/);

  const outcome = await w.live('run-1');
  assert.equal(outcome.exitCode, 0, outcome.lines.join('\n'));
  assert.equal(w.calls.filter((call) => call.method === 'sendPoll').length, 8);
  const statuses = Object.values(w.record()['2026-11'] ?? {}).flatMap((kinds) =>
    Object.values(kinds).map((entry) => entry.status),
  );
  assert.deepEqual(new Set(statuses), new Set(['delivered']));

  // Replaying the same run sends nothing.
  const replay = await w.live('run-1');
  assert.equal(replay.exitCode, 0);
  assert.equal(w.calls.length, 8);
});

test('a live run cannot send claims prepared by another run', async () => {
  const w = world();
  await w.prepare('run-1');
  const outcome = await w.live('run-2');
  assert.equal(outcome.exitCode, 1);
  assert.equal(w.calls.length, 0);
});

test('each group is sent its own style and only to its own chat', async () => {
  const w = world({
    settings: {
      test: group(),
      club: group({ style: 'weekly', holidays: NO_HOLIDAYS }),
    },
  });
  await w.prepare('run-1');
  await w.live('run-1');
  const questions = (chatId: string) =>
    w.calls.filter((call) => call.chatId === chatId).map((call) => call.question);
  assert.deepEqual(questions('-1001'), [
    'Friday TT Sessions, 7-10pm',
    'Saturday TT Sessions',
    'Sunday TT Sessions, 5-7pm',
    'Public Holiday TT Sessions',
  ]);
  assert.deepEqual(questions('-1002'), [
    'TT Sessions, 1 Nov',
    'TT Sessions, 6-8 Nov',
    'TT Sessions, 13-15 Nov',
    'TT Sessions, 20-22 Nov',
    'TT Sessions, 27-29 Nov',
  ]);
});

// 005 AC12 (R17, R18)
test('a scheduled run processes only groups whose send day has come', async () => {
  const w = world({ settings: { test: group({ sendDay: 24 }), club: group({ sendDay: 26 }) } });
  w.state.now = new Date('2026-10-23T01:17:00Z');
  const early = await w.prepare('run-1', '--scheduled');
  assert.equal(early.exitCode, 0);
  assert.equal(w.state.holidayFetches, 0);
  assert.ok(!existsSync(w.deliveryPath));
  assert.equal((await w.live('run-1')).exitCode, 0);
  assert.equal(w.calls.length, 0);

  w.state.now = new Date('2026-10-25T01:17:00Z'); // the 24th's run was dropped
  await w.prepare('run-2', '--scheduled');
  assert.deepEqual(Object.keys(w.record()['2026-11'] ?? {}), ['test']);
});

// 005 AC13 (R19)
test('a settled group is never sent more, even after its style changes', async () => {
  const w = world({ settings: { test: group() }, destinations: 'test=-1001' });
  await w.prepare('run-1', '--scheduled');
  await w.live('run-1');
  const sent = w.calls.length;

  w.state.settings = { test: group({ style: 'weekly', sendDay: 1 }) };
  w.state.now = new Date('2026-10-26T01:17:00Z');
  const next = await w.prepare('run-2', '--scheduled');
  assert.equal(next.exitCode, 0);
  await w.live('run-2');
  assert.equal(w.calls.length, sent);

  // 005 AC28 (R39): nor by a manual run from a stale page.
  assert.equal((await w.prepare('run-3', '--to', 'test')).exitCode, 0);
  await w.live('run-3');
  assert.equal(w.calls.length, sent);
});

test('an outstanding claim is reported by name and does not block another group', async () => {
  const w = world({ settings: { test: group(), club: group({ sendDay: 26 }) } });
  await w.prepare('run-1', '--scheduled'); // test is claimed, then the run dies
  w.state.now = new Date('2026-10-26T01:17:00Z');
  const next = await w.prepare('run-2', '--scheduled');
  assert.match(next.lines.join('\n'), /test.*fridays/);
  assert.equal(next.exitCode, 0, 'club still has work to send');
  const outcome = await w.live('run-2');
  assert.equal(outcome.exitCode, 1, 'the outstanding claim must still fail the run');
  assert.deepEqual(new Set(w.calls.map((call) => call.chatId)), new Set(['-1002']));

  w.state.now = new Date('2026-10-27T01:17:00Z');
  assert.equal((await w.prepare('run-3', '--scheduled')).exitCode, 1);
});

// 005 AC15 (R21)
test('settings edited after prepare do not change what is sent', async () => {
  const w = world({ settings: { test: group() }, destinations: 'test=-1001' });
  await w.prepare('run-1');
  w.state.settings = { test: group({ style: 'weekly' }) };
  const outcome = await w.live('run-1');
  assert.equal(outcome.exitCode, 0);
  assert.equal(w.calls[0]?.question, 'Friday TT Sessions, 7-10pm');
  assert.equal(w.calls.length, 4);
});

// 005 AC16 (R22, R23)
test('one group failing does not stop another', async () => {
  const w = world({ destinations: 'test=-1001,club=-1002,extra=-1003' });
  w.state.settings = { ...BOTH, absent: group() };
  const prepared = await w.prepare('run-1');
  assert.equal(prepared.exitCode, 0);
  assert.match(prepared.lines.join('\n'), /extra.*no settings/);
  assert.match(prepared.lines.join('\n'), /absent.*chat ID/);

  w.state.respond = (call) =>
    call.chatId === '-1001'
      ? reject()
      : new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
  const outcome = await w.live('run-1');
  assert.equal(outcome.exitCode, 1);
  assert.equal(w.calls.filter((call) => call.chatId === '-1001').length, 1);
  assert.equal(w.calls.filter((call) => call.chatId === '-1002').length, 4);
  assert.equal(w.calls.filter((call) => call.chatId === '-1003').length, 0);
  assert.equal(w.record()['2026-11']?.test?.fridays?.status, 'claimed');
});

// 005 AC11 (R16)
test('a group whose polls cannot be built is never claimed', async () => {
  const w = world({ settings: { test: group(), club: group({ holidays: NO_HOLIDAYS }) } });
  const crowded = ['02', '03', '04', '05', '09', '10'].map((day) => ({
    date: `2026-11-${day}`,
    name: 'Fake',
  }));
  const outcome = await run(
    parseConfig({ TELEGRAM_DESTINATIONS: 'test=-1001,club=-1002' }, ['--prepare', '--claim', 'r']),
    {
      now: OCT_25,
      snapshot: crowded,
      settings: w.state.settings,
      deliveryPath: w.deliveryPath,
      outboxPath: join(w.deliveryPath, '..', 'outbox.json'),
      registrationsPath: w.registrationsPath,
    },
  );
  assert.match(outcome.lines.join('\n'), /test.*13/);
  assert.deepEqual(Object.keys(w.record()['2026-11'] ?? {}), ['club']);
});

// 002 AC4 (R5, R6)
test('an ambiguous timeout keeps the claim and is never resent automatically', async () => {
  const w = world({ settings: { test: group() }, destinations: 'test=-1001' });
  await w.prepare('run-1');
  w.state.respond = () => {
    throw new DOMException('The operation was aborted.', 'TimeoutError');
  };
  assert.equal((await w.live('run-1')).exitCode, 1);
  assert.equal(w.calls.length, 1);

  assert.equal((await w.prepare('run-2')).exitCode, 1);
  assert.equal((await w.prepare('run-3', '--only', 'fridays')).exitCode, 1);
  await w.live('run-3');
  assert.equal(w.calls.length, 1);
});

test('forced recovery can target only the inspected group and poll', async () => {
  const w = world();
  await w.prepare('run-1');
  w.state.respond = (call) => (call.chatId === '-1002' ? reject() : accepted(call));
  await w.live('run-1');
  w.calls.length = 0;

  w.state.respond = accepted;
  const forced = await w.prepare('run-2', '--force', '--to', 'club', '--only', 'fridays');
  assert.equal(forced.exitCode, 0);
  assert.equal((await w.live('run-2')).exitCode, 0);
  assert.deepEqual(
    w.calls.map((call) => [call.chatId, call.question]),
    [['-1002', 'Friday TT Sessions, 7-10pm']],
  );
});

// 005 AC27 (R38): the dashboard's confirmed resend.
test('a forced manual run resends a delivered group in full', async () => {
  const w = world({ settings: { test: group() }, destinations: 'test=-1001' });
  await w.prepare('run-1');
  await w.live('run-1');
  await w.prepare('run-2', '--force', '--to', 'test');
  await w.live('run-2');
  assert.equal(w.calls.length, 8);
});

// 005 AC26 (R37), AC30 (R42)
test('a past month is refused and the current month drops dates already past', async () => {
  const w = world({ settings: { test: group() }, destinations: 'test=-1001' });
  w.state.now = new Date('2027-03-15T04:00:00Z');
  const past = await w.prepare('run-1', '--month', '2027-02');
  assert.equal(past.exitCode, 1);
  assert.match(past.lines.join('\n'), /2027-02/);
  assert.ok(!existsSync(w.deliveryPath));

  const current = await w.preview('--month', '2027-03');
  assert.ok(current.lines.includes('  - 19 Mar'));
  assert.ok(!current.lines.includes('  - 12 Mar'));

  w.state.now = new Date('2027-03-30T04:00:00Z');
  const over = await w.prepare('run-2', '--month', '2027-03');
  assert.equal(over.exitCode, 0);
  assert.ok(!existsSync(w.deliveryPath));
});

// 005 AC17 (R24)
test('a manual run ignores send days', async () => {
  const w = world({ settings: { test: group({ sendDay: 28 }) }, destinations: 'test=-1001' });
  w.state.now = new Date('2026-10-02T01:17:00Z');
  await w.prepare('run-1', '--to', 'test');
  assert.ok(w.record()['2026-11']?.test?.fridays);
});

test('selecting a poll that no group has is an error, not a silent success', async () => {
  const w = world();
  const outcome = await w.prepare('run-1', '--only', 'mondays');
  assert.equal(outcome.exitCode, 1);
  assert.ok(!existsSync(w.deliveryPath));
});

// 004 AC6 (R5)
test('a narrowed preview still leaves a holiday out of the Friday poll', async () => {
  const outcome = await world().preview('--month', '2027-01', '--only', 'fridays', '--offline');
  assert.equal(outcome.exitCode, 0);
  assert.ok(outcome.lines.includes('  - 8 Jan'));
  assert.ok(!outcome.lines.includes('  - 1 Jan'));
});

// 005 AC7 (R11), 001 R15
test('an uncovered year sends the ordinary polls and fails the run', async () => {
  const w = world({ settings: { test: group() }, destinations: 'test=-1001' });
  const prepared = await w.prepare('run-1', '--month', '2030-05');
  assert.equal(prepared.exitCode, 0);
  const outcome = await w.live('run-1');
  assert.equal(outcome.exitCode, 1);
  assert.equal(w.calls.length, 3);
  assert.ok(!w.record()['2030-05']?.test?.holidays);
});

test('holiday data is not requested when no group being sent uses it', async () => {
  const w = world({ settings: { test: group({ holidays: NO_HOLIDAYS }) } });
  await w.prepare('run-1');
  assert.equal(w.state.holidayFetches, 0);
});

test('a covered month without holidays sends its message once', async () => {
  const w = world();
  await w.prepare('run-1', '--month', '2026-12');
  assert.equal((await w.live('run-1')).exitCode, 0);
  assert.equal(w.calls.filter((call) => call.method === 'sendMessage').length, 2);
});

test('preview contacts nothing, writes nothing and names each group', async () => {
  const w = world();
  const outcome = await w.preview('--offline');
  assert.equal(outcome.exitCode, 0);
  assert.equal(w.calls.length + w.state.holidayFetches, 0);
  assert.ok(!existsSync(w.deliveryPath));
  assert.match(outcome.lines.join('\n'), /test[\s\S]*club/);
  assert.doesNotMatch(outcome.lines.join('\n'), /live holiday source unavailable/i);
});

test('corrupt delivery state stops the run instead of resending', async () => {
  const w = world();
  writeFileSync(w.deliveryPath, '{ not json');
  assert.equal((await w.prepare('run-1')).exitCode, 1);
});

test('no source file derives a chat id from a Telegram response', () => {
  const files = readdirSync('src').filter((name) => name.endsWith('.ts'));
  for (const file of files) {
    const source = readFileSync(join('src', file), 'utf8');
    assert.ok(!/\.chat\??\.\s*id/.test(source), `${file} appears to read a chat id from Telegram`);
  }
});

// 006 AC1 (R1, R3): the public record says what each poll's options mean.
test('sending registers every poll option, and a resend replaces the registration', async () => {
  const w = world({ settings: { test: group() }, destinations: 'test=-1001' });
  await w.prepare('run-1');
  assert.equal((await w.live('run-1')).exitCode, 0);

  const first = loadRegistrations(w.registrationsPath);
  assert.equal(Object.keys(first).length, 4);
  const saturdays = Object.entries(first).filter(([, poll]) => poll.kind === 'saturdays');
  const [id, saturday] = saturdays[0] ?? assert.fail('saturdays not registered');
  assert.equal(saturday.alias, 'test');
  assert.equal(saturday.month, '2026-11');
  assert.deepEqual(saturday.options.slice(0, 2), [
    { id: `${id}-0`, session: { date: '2026-11-07', slot: '10am-12pm' } },
    { id: `${id}-1`, session: { date: '2026-11-07', slot: '7-9pm' } },
  ]);
  assert.equal(saturday.options.at(-1)?.session, null);

  await w.prepare('run-2', '--force', '--only', 'saturdays');
  assert.equal((await w.live('run-2')).exitCode, 0);
  const second = loadRegistrations(w.registrationsPath);
  assert.equal(Object.keys(second).length, 4);
  assert.equal(second[id], undefined);
});

// 006 AC2 (R2): votes are secondary; the poll itself must never be sent twice.
test('a poll that cannot be registered stays delivered, is not resent, and is reported', async () => {
  for (const broken of ['reply', 'file']) {
    const w = world({
      settings: { test: group({ holidays: NO_HOLIDAYS }) },
      destinations: 'test=-1001',
    });
    if (broken === 'reply') {
      w.state.respond = () =>
        new Response(JSON.stringify({ ok: true, result: { poll: { id: '1', options: [] } } }));
    } else writeFileSync(w.registrationsPath, '{ not json');

    await w.prepare('run-1');
    const outcome = await w.live('run-1');
    assert.equal(w.calls.length, 3, broken);
    assert.match(outcome.lines.join('\n'), /test: fridays was sent, but its votes cannot be read/);
    assert.equal(outcome.exitCode, 1, 'the owner must hear about it');
    assert.deepEqual(
      Object.values(w.record()['2026-11']?.test ?? {}).map((entry) => entry.status),
      ['delivered', 'delivered', 'delivered'],
    );
    await w.live('run-1');
    assert.equal(w.calls.length, 3, broken);
  }
});
