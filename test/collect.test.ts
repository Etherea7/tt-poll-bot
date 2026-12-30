import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collect } from '../src/collect.ts';
import type { TelegramUpdate } from '../src/telegram.ts';
import type { VoteStore } from '../src/votes.ts';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const NOW = new Date('2027-02-01T04:00:00Z');
const vote = (id: number, poll = 'p1'): TelegramUpdate => ({
  update_id: id,
  poll_answer: {
    poll_id: poll,
    user: { id: 9000 + id, first_name: 'Zebedee', last_name: 'Quux' },
    option_ids: [0],
    option_persistent_ids: ['opt'],
  },
});

/** A real private store on disk, and a Telegram that forgets what is acknowledged. */
function world() {
  const root = mkdtempSync(join(tmpdir(), 'ttvotes-')).replaceAll('\\', '/');
  const remote = `${root}/owner/votes.git`;
  mkdirSync(remote, { recursive: true });
  git(remote, 'init', '--quiet', '--bare', '--initial-branch=main');
  const seed = `${root}/seed`;
  git(root, 'clone', '--quiet', remote, seed);
  git(
    seed,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.com',
    'commit',
    '--quiet',
    '--allow-empty',
    '-m',
    'seed',
  );
  git(seed, 'push', '--quiet', 'origin', 'HEAD:main');

  const state = {
    now: NOW,
    updates: [] as TelegramUpdate[],
    offsets: [] as number[],
    allowed: [] as unknown[],
    storeStatus: 401,
    telegramStatus: 200,
  };
  const registrationsPath = `${root}/registrations.json`;
  writeFileSync(
    registrationsPath,
    JSON.stringify({
      p1: {
        alias: 'test',
        month: '2027-02',
        kind: 'fridays',
        options: [{ id: 'opt', session: { date: '2027-02-05', slot: '7-10pm' } }],
      },
    }),
  );

  let runs = 0;
  /** Every run starts from a fresh checkout, as on GitHub. */
  const checkout = () => {
    runs += 1;
    const dir = `${root}/run-${runs}`;
    git(root, 'clone', '--quiet', remote, dir);
    return dir;
  };
  const run = (storeDir = checkout(), repository = 'owner/votes') =>
    collect({
      now: state.now,
      repository,
      storeDir,
      registrationsPath,
      webFetch: (async () => new Response('', { status: state.storeStatus })) as typeof fetch,
      telegram: {
        token: '123:FAKE',
        fetchImpl: (async (_url: unknown, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body));
          state.offsets.push(body.offset);
          state.allowed = body.allowed_updates;
          if (state.telegramStatus !== 200) {
            return new Response('{"ok":false}', { status: state.telegramStatus });
          }
          state.updates = state.updates.filter((update) => update.update_id >= body.offset);
          const result = state.updates.slice(0, body.limit);
          return new Response(JSON.stringify({ ok: true, result }));
        }) as typeof fetch,
      },
    });
  return {
    state,
    remote,
    root,
    checkout,
    run,
    pushed: () => JSON.parse(git(remote, 'show', 'main:votes.json')) as VoteStore,
  };
}

// AC3, AC8 (R4, R11, R13)
test('votes reach the private store and the output names nobody', async () => {
  const w = world();
  w.state.updates = [vote(50), vote(51, 'p9')];
  const { exitCode, lines } = await w.run();
  const output = lines.join('\n');
  assert.equal(exitCode, 0, output);
  assert.deepEqual(w.state.allowed, ['poll', 'poll_answer']);
  assert.match(output, /p9/, 'an unregistered poll is named by ID');
  assert.doesNotMatch(output, /Zebedee|Quux|905[01]/);
  const store = w.pushed();
  assert.equal(store.offset, 52);
  assert.equal(store.lastSync, NOW.toISOString());
  assert.deepEqual(store.polls.p1?.votes, { 9050: ['opt'] });
  assert.deepEqual(store.polls.p9?.votes, { 9051: ['opt'] });
});

// R8: 250 waiting votes are read at once, each page pushed before the next.
test('a backlog is read page by page, acknowledging only what is already pushed', async () => {
  const w = world();
  w.state.updates = Array.from({ length: 250 }, (_, index) => vote(index + 1));
  assert.equal((await w.run()).exitCode, 0);
  assert.deepEqual(w.state.offsets, [0, 101, 201]);
  assert.equal(Object.keys(w.pushed().polls.p1?.votes ?? {}).length, 250);
  assert.equal(git(w.remote, 'rev-list', '--count', 'main').trim(), '4');
});

// AC6 (R8, R9)
test('a failed push loses nothing: the next run asks for the same votes', async () => {
  const w = world();
  w.state.updates = Array.from({ length: 150 }, (_, index) => vote(index + 1));
  const dir = w.checkout();
  renameSync(w.remote, `${w.remote}.away`);
  const failed = await w.run(dir);
  assert.equal(failed.exitCode, 1);
  assert.doesNotMatch(failed.lines.join('\n'), /Zebedee|Quux/);
  assert.deepEqual(w.state.offsets, [0], 'nothing more is acknowledged after a failed push');

  renameSync(`${w.remote}.away`, w.remote);
  assert.equal((await w.run()).exitCode, 0);
  assert.deepEqual(w.state.offsets, [0, 0, 101]);
  assert.equal(Object.keys(w.pushed().polls.p1?.votes ?? {}).length, 150);
});

test('a Telegram failure exits non-zero and stores nothing', async () => {
  const w = world();
  w.state.telegramStatus = 409;
  assert.equal((await w.run()).exitCode, 1);
  assert.throws(() => w.pushed());
});

// Telegram restarts update IDs at a random number after a quiet week, which may
// be below the stored offset.
test('after a quiet spell the stored offset is dropped so new votes are not hidden', async () => {
  const w = world();
  w.state.updates = [vote(5000)];
  await w.run();
  w.state.now = new Date(NOW.getTime() + 3_600_000);
  await w.run();
  w.state.now = new Date(NOW.getTime() + 8 * 86_400_000);
  w.state.updates = [vote(12)];
  assert.equal((await w.run()).exitCode, 0);
  assert.deepEqual(w.state.offsets, [0, 5001, 0]);
  assert.equal(w.pushed().offset, 13);
  assert.deepEqual(Object.keys(w.pushed().polls.p1?.votes ?? {}), ['9012', '14000']);
});

// AC9 (R12)
test('a store that is public, or cannot be confirmed private, stops before Telegram', async () => {
  for (const status of [200, 301, 429, 500]) {
    const w = world();
    w.state.storeStatus = status;
    w.state.updates = [vote(1)];
    assert.equal((await w.run()).exitCode, 1, String(status));
    assert.deepEqual(w.state.offsets, []);
  }
});

// Without this, git would climb to the public checkout and commit names there.
test('a store folder that is not a checkout of the private store is refused', async () => {
  const w = world();
  const outer = w.checkout();
  const missing = `${outer}/.votes`;
  mkdirSync(missing);
  assert.equal((await w.run(missing)).exitCode, 1);
  assert.equal((await w.run(w.checkout(), 'owner/other')).exitCode, 1);
  assert.deepEqual(w.state.offsets, []);
  assert.equal(existsSync(`${missing}/votes.json`), false);
});

// AC3, AC9 (R4, R14)
test('the collection workflow is hourly, alone, read-only here, and uses the deploy key', () => {
  const workflow = readFileSync('.github/workflows/vote-collection.yml', 'utf8');
  assert.match(workflow, /cron: '\d+ \* \* \* \*'/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /concurrency:\s+group: vote-collection\s+cancel-in-progress: false/);
  assert.match(workflow, /permissions:\s+contents: read/);
  assert.doesNotMatch(workflow, /contents: write|github\.token|npm /);
  assert.match(workflow, /ssh-key: \$\{\{ secrets\.VOTES_DEPLOY_KEY \}\}/);
  assert.match(readFileSync('.gitignore', 'utf8'), /^\.votes\/$/m);
});
