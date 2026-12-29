import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Item } from '../site/rules/polls.js';

/** Local to one workflow run and never committed. */
export const OUTBOX_PATH = '.outbox.json';

/**
 * The finished work one prepare step hands to its own send step.
 *
 * Between the two, the workflow pushes claims and may rebase onto a newer
 * settings file. Sending from here rather than rebuilding guarantees that what
 * goes out is what was claimed. (005 R21)
 */
export interface Outbox {
  readonly claimId: string;
  readonly month: string;
  readonly groups: readonly { readonly alias: string; readonly items: readonly Item[] }[];
  /** Failures that must still turn the run red after the healthy groups send. */
  readonly problems: readonly string[];
}

export function saveOutbox(outbox: Outbox, path: string): void {
  writeFileSync(path, `${JSON.stringify(outbox, null, 2)}\n`, 'utf8');
}

/** Load the outbox, refusing one that another run prepared. */
export function loadOutbox(path: string, claimId: string): Outbox {
  if (!existsSync(path)) throw new Error('nothing was prepared by this run');
  const outbox = JSON.parse(readFileSync(path, 'utf8')) as Outbox;
  if (outbox.claimId !== claimId) {
    throw new Error('delivery blocked: the prepared polls belong to another claim id');
  }
  return outbox;
}
