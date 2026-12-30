import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PollItem, SessionRef } from '../site/rules/polls.js';

/** Public, so it says what polls and options mean and nothing about people. */
export const REGISTRATIONS_PATH = 'state/registrations.json';

export interface RegisteredOption {
  /** Telegram's persistent option ID, which survives options being added. */
  readonly id: string;
  /** Null marks the `cmi` answer, as in the poll it came from. */
  readonly session: SessionRef | null;
}

export interface Registration {
  readonly alias: string;
  readonly month: string;
  readonly kind: string;
  readonly options: readonly RegisteredOption[];
}

/** Telegram poll ID to what that poll asked. */
export type Registrations = Readonly<Record<string, Registration>>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function isRegistration(value: unknown): value is Registration {
  return (
    isObject(value) &&
    typeof value.alias === 'string' &&
    typeof value.month === 'string' &&
    /^\d{4}-\d{2}$/.test(value.month) &&
    typeof value.kind === 'string' &&
    Array.isArray(value.options) &&
    value.options.every(
      (option) =>
        isObject(option) &&
        typeof option.id === 'string' &&
        (option.session === null ||
          (isObject(option.session) &&
            typeof option.session.date === 'string' &&
            typeof option.session.slot === 'string')),
    )
  );
}

export function loadRegistrations(path: string): Registrations {
  if (!existsSync(path)) return {};
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error('registrations.json is not valid JSON');
  }
  if (!isObject(value) || !Object.values(value).every(isRegistration)) {
    throw new Error('registrations.json is damaged');
  }
  return value as Registrations;
}

/**
 * Match Telegram's reply to the poll that was sent. (006 R1, R2)
 *
 * All or nothing: with one option unmatched, votes for that timing would
 * silently vanish from the calendar.
 */
function matchOptions(item: PollItem, reply: unknown): { id: string; options: RegisteredOption[] } {
  const poll = isObject(reply) && isObject(reply.poll) ? reply.poll : {};
  const echoed: unknown[] = Array.isArray(poll.options) ? poll.options : [];
  const options = item.options.flatMap((text, index) => {
    const option = echoed[index];
    if (!isObject(option) || option.text !== text) return [];
    if (typeof option.persistent_id !== 'string' || option.persistent_id === '') return [];
    return [{ id: option.persistent_id, session: item.sessions[index] ?? null }];
  });
  if (typeof poll.id !== 'string' || poll.id === '' || options.length !== item.options.length) {
    throw new Error('Telegram did not return an ID for the poll and every option');
  }
  return { id: poll.id, options };
}

/** Record a sent poll, replacing any earlier one it repeats. (006 R1, R3) */
export function registerPoll(
  path: string,
  { alias, month }: { readonly alias: string; readonly month: string },
  item: PollItem,
  reply: unknown,
): void {
  const { id, options } = matchOptions(item, reply);
  const kept = Object.entries(loadRegistrations(path)).filter(
    ([, poll]) => poll.alias !== alias || poll.month !== month || poll.kind !== item.kind,
  );
  const registrations: Registrations = {
    ...Object.fromEntries(kept),
    [id]: { alias, month, kind: item.kind, options },
  };
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(registrations, null, 2)}\n`, 'utf8');
  renameSync(temporary, path);
}
