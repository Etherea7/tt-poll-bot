import { singaporeDate } from '../site/rules/clock.js';
import { assertNotPublic, openPrivateStore } from './private-store.ts';
import { loadRegistrations } from './registrations.ts';
import type { TelegramConfig } from './telegram.ts';
import { getUpdates, redactToken, UPDATE_PAGE_SIZE } from './telegram.ts';
import type { VoteStore } from './votes.ts';
import { applyUpdate, pruneVotes } from './votes.ts';

/** Far above any real backlog; stops a run that would otherwise never end. */
export const MAX_PAGES = 20;

/** Telegram drops unread updates after 24 hours, so by now none are pending. */
const QUIET_MS = 48 * 3_600_000;

export interface CollectDeps {
  readonly now: Date;
  /** `owner/name` of the private repository holding the votes. */
  readonly repository: string;
  readonly storeDir: string;
  readonly registrationsPath: string;
  readonly telegram: TelegramConfig;
  readonly webFetch: typeof fetch;
}

/**
 * Where to resume reading.
 *
 * After a week without updates Telegram restarts their IDs at a random number,
 * possibly below the stored offset, which would hide every new vote. Zero asks
 * for whatever is unread instead.
 */
const resumeFrom = (store: VoteStore, now: Date): number =>
  store.lastUpdate !== null && now.getTime() - Date.parse(store.lastUpdate) > QUIET_MS
    ? 0
    : store.offset;

/**
 * Move waiting votes from Telegram into the private store. (006 R4-R13)
 *
 * Each page is pushed before the next is requested, because requesting it makes
 * Telegram delete the previous one. Output is public: counts and poll IDs only.
 */
export async function collect(
  deps: CollectDeps,
): Promise<{ readonly exitCode: number; readonly lines: readonly string[] }> {
  const lines: string[] = [];
  try {
    await assertNotPublic(deps.repository, deps.webFetch);
    const files = openPrivateStore(deps.storeDir, deps.repository);
    const registrations = loadRegistrations(deps.registrationsPath);
    const today = singaporeDate(deps.now);
    const now = deps.now.toISOString();

    let store = files.load();
    let offset = resumeFrom(store, deps.now);
    let answers = 0;
    let more = true;
    for (let page = 1; more && page <= MAX_PAGES; page += 1) {
      const updates = await getUpdates(deps.telegram, offset);
      more = updates.length >= UPDATE_PAGE_SIZE;
      for (const update of updates) {
        store = applyUpdate(store, update, registrations, today);
        if (update.poll_answer) answers += 1;
        offset = update.update_id + 1;
      }
      store = pruneVotes(
        {
          ...store,
          offset,
          lastUpdate: updates.length > 0 ? now : store.lastUpdate,
          lastSync: more ? store.lastSync : now,
        },
        registrations,
        today,
      );
      files.publish(store);
    }

    lines.push(`stored ${answers} vote update(s)`);
    if (more) lines.push('more votes are waiting; the next run continues');
    const unregistered = Object.keys(store.polls).filter((pollId) => !registrations[pollId]);
    if (unregistered.length > 0) {
      lines.push(`kept votes for unregistered poll(s): ${unregistered.join(', ')}`);
    }
    return { exitCode: 0, lines };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    lines.push(`collection failed: ${redactToken(message, deps.telegram.token)}`);
    return { exitCode: 1, lines };
  }
}
