import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { VoteStore } from './votes.ts';
import { emptyStore, parseVoteStore } from './votes.ts';

const VOTES_FILE = 'votes.json';

export interface PrivateStore {
  load(): VoteStore;
  /** Commit and push; throws unless the votes are safely in the remote. */
  publish(store: VoteStore): void;
}

function git(dir: string, args: readonly string[]): string {
  try {
    return execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    }).trim();
  } catch (error) {
    // Only the last line of stderr, which names the cause (such as a rejected
    // key). Git's output for these commands never contains file contents.
    const stderr = String((error as { stderr?: unknown }).stderr ?? '').trim();
    const command = args.find((arg) => /^(remote|add|status|commit|push)$/.test(arg));
    throw new Error(`git ${command} failed in the vote store: ${stderr.split('\n').at(-1)}`);
  }
}

/**
 * Refuse to hold votes in a repository anyone can read. (006 R12)
 *
 * Asks as an anonymous Git client. Only "sign in" or "not found" counts as
 * private; a rate limit, redirect or outage proves nothing, so it also stops.
 */
export async function assertNotPublic(repository: string, webFetch: typeof fetch): Promise<void> {
  const { status } = await webFetch(
    `https://github.com/${repository}.git/info/refs?service=git-upload-pack`,
    { redirect: 'manual', signal: AbortSignal.timeout(30_000) },
  );
  if (status === 200) throw new Error('the vote store is publicly readable; make it private');
  if (status !== 401 && status !== 404) {
    throw new Error(`could not confirm that the vote store is private (HTTP ${status})`);
  }
}

/** Open the checkout of exactly the repository whose privacy was confirmed. */
export function openPrivateStore(dir: string, repository: string): PrivateStore {
  // Without its own .git, git would climb to the public checkout around it and
  // commit people's names there.
  if (!existsSync(join(dir, '.git'))) throw new Error('the vote store is not checked out');
  const origin = git(dir, ['remote', 'get-url', 'origin']).replace(/\.git$/, '');
  if (!/[/:]$/.test(origin.slice(0, -repository.length)) || !origin.endsWith(repository)) {
    throw new Error('the vote store checkout belongs to another repository');
  }

  const path = join(dir, VOTES_FILE);
  return {
    load: () => (existsSync(path) ? parseVoteStore(readFileSync(path, 'utf8')) : emptyStore()),
    publish(store) {
      writeFileSync(path, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
      git(dir, ['add', VOTES_FILE]);
      if (git(dir, ['status', '--porcelain', VOTES_FILE]) !== '') {
        git(dir, [
          '-c',
          'user.name=github-actions[bot]',
          '-c',
          'user.email=41898282+github-actions[bot]@users.noreply.github.com',
          'commit',
          '--quiet',
          '-m',
          'update votes',
        ]);
      }
      git(dir, ['push', '--quiet', 'origin', 'HEAD']);
    },
  };
}
