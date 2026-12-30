import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createGitHub } from '../site/github.js';
import type { Settings } from '../site/rules/settings.js';

const TOKEN = 'github_pat_FAKE';
const settings: Settings = {
  club: {
    sendDay: 24,
    style: 'weekly',
    days: { friday: { slots: ['7-10pm'], venue: 'Café', allowAddingOptions: false } },
    holidays: { enabled: false, slots: ['AM'], venue: '' },
  },
};

function client(respond: () => Response, token = TOKEN) {
  const calls: { url: string; init: RequestInit; headers: Record<string, string> }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, headers: init.headers as Record<string, string> });
    return respond();
  }) as unknown as typeof fetch;
  return { calls, github: createGitHub({ fetchImpl, getToken: () => token }) };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

// 005 AC21, AC23 (R30, R32)
test('saving commits only the settings file, on the version it was loaded from', async () => {
  const { calls, github } = client(() => json({ content: { sha: 'new' } }));
  assert.equal(await github.saveSettings(settings, 'old', 'Update club'), 'new');
  assert.equal(calls.length, 1);
  const [{ url, init, headers }] = calls as [(typeof calls)[0]];
  assert.equal(
    url,
    'https://api.github.com/repos/Etherea7/tt-poll-bot/contents/settings/groups.json',
  );
  assert.equal(init.method, 'PUT');
  const body = JSON.parse(String(init.body));
  assert.deepEqual([body.sha, body.branch, body.message], ['old', 'main', 'Update club']);
  const text = Buffer.from(body.content, 'base64').toString('utf8');
  assert.equal(text, `${JSON.stringify(settings, null, 2)}\n`);
  assert.equal(headers.Authorization, `Bearer ${TOKEN}`);
  assert.doesNotMatch(url + String(init.body), /github_pat/);
});

test('a save over someone else’s change is refused', async () => {
  const { github } = client(() => json({ message: 'does not match' }, 409));
  await assert.rejects(github.saveSettings(settings, 'old', 'm'), { reason: 'stale' });
});

test('settings are read with their version, and accents survive', async () => {
  const content = Buffer.from(JSON.stringify(settings)).toString('base64');
  const { calls, github } = client(
    () => json({ sha: 'v1', content: `${content.slice(0, 20)}\n${content.slice(20)}` }),
    '',
  );
  assert.deepEqual(await github.readSettings(), { settings, sha: 'v1' });
  // A cached answer would hide a send or a save made moments ago. (R38)
  assert.equal(calls[0]?.init.cache, 'no-store');
  assert.equal(calls[0]?.headers.Authorization, undefined);
});

test('a missing file reads as empty, but a missing votes file is reported', async () => {
  const { github } = client(() => json({}, 404));
  assert.deepEqual(await github.readRegistrations(), {});
  await assert.rejects(github.readVotes(), { reason: 'missing' });
});

// 005 AC25, AC27 (R36, R38, R39)
test('sending dispatches one group and one month, forced only when asked', async () => {
  for (const force of [false, true]) {
    const { calls, github } = client(() => json({ html_url: 'https://github.com/run/1' }));
    const url = await github.send({ alias: 'club', month: '2027-02', force });
    assert.equal(url, 'https://github.com/run/1');
    assert.equal(calls.length, 1);
    assert.match(calls[0]?.url ?? '', /\/actions\/workflows\/monthly-polls\.yml\/dispatches$/);
    assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), {
      ref: 'main',
      inputs: { month: '2027-02', to: 'club', preview: 'false', force: String(force) },
    });
  }
});

test('failures say what to do and never show the token', async () => {
  const cases: [number, Record<string, string>, string, RegExp][] = [
    [401, {}, 'token', /token/],
    [403, {}, 'forbidden', /Actions|Contents/],
    [403, { 'x-ratelimit-remaining': '0' }, 'limit', /hour/],
    [500, {}, 'failed', /500/],
  ];
  for (const [status, headers, reason, text] of cases) {
    const { github } = client(() => new Response(`{"message":"${TOKEN}"}`, { status, headers }));
    await assert.rejects(
      github.send({ alias: 'club', month: '2027-02', force: false }),
      (error) => {
        const { message, reason: actual } = error as Error & { reason: string };
        assert.equal(actual, reason);
        assert.match(message, text);
        assert.doesNotMatch(message, /github_pat/);
        return true;
      },
    );
  }
});

// 005 AC20, AC23 (R29, R34)
test('the page loads only its own files and may contact only GitHub', () => {
  const html = readFileSync('site/index.html', 'utf8');
  const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? '';
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /script-src 'self'(;|$)/);
  assert.match(policy, /connect-src https:\/\/api\.github\.com(;|$)/);
  assert.doesNotMatch(policy, /unsafe|\*/);
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc="\.\/)|\sstyle=|\son\w+=/);
  const files = readdirSync('site', { recursive: true, encoding: 'utf8' }).filter((f) =>
    f.endsWith('.js'),
  );
  for (const file of files) {
    const code = readFileSync(`site/${file}`, 'utf8');
    assert.doesNotMatch(
      code,
      /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(/,
      file,
    );
    for (const [, from] of code.matchAll(/^(?:import|export)\b.*?from '([^']+)'/gms)) {
      assert.match(from ?? '', /^\.\.?\//, `${file} imports ${from}`);
    }
  }
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).dependencies, undefined);
});

test('the site is published from main only, without write access to the code', () => {
  const workflow = readFileSync('.github/workflows/pages.yml', 'utf8');
  assert.match(workflow, /branches: \[main\]/);
  assert.match(workflow, /path: site\b/);
  assert.doesNotMatch(workflow, /contents: write/);
});
