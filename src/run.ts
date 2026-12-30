import type { YearMonth } from '../site/rules/clock.js';
import { monthKey, resolveTargetMonth, singaporeDate } from '../site/rules/clock.js';
import { formatMonthLabel } from '../site/rules/format.js';
import { coversYear, holidaysInMonth } from '../site/rules/holidays.js';
import type { Item } from '../site/rules/polls.js';
import { buildGroupPolls } from '../site/rules/polls.js';
import { isDue, isSettled } from '../site/rules/schedule.js';
import type { GroupSettings, Settings } from '../site/rules/settings.js';
import type { RunConfig } from './config.ts';
import type { DeliveryRecord } from './delivery.ts';
import {
  claimsForRun,
  loadDeliveryRecord,
  markDelivered,
  prepareClaims,
  saveDeliveryRecord,
} from './delivery.ts';
import type { HolidayResult, HolidayRow } from './holidays.ts';
import { resolveHolidays } from './holidays.ts';
import type { Outbox } from './outbox.ts';
import { loadOutbox, saveOutbox } from './outbox.ts';
import { registerPoll } from './registrations.ts';
import type { TelegramConfig } from './telegram.ts';
import { sendMessage, sendPoll } from './telegram.ts';

export interface RunOutcome {
  readonly exitCode: number;
  readonly lines: readonly string[];
}

export interface RunDeps {
  readonly now: Date;
  readonly snapshot: readonly HolidayRow[];
  readonly settings: Settings;
  readonly deliveryPath: string;
  readonly outboxPath: string;
  readonly registrationsPath: string;
  readonly holidayFetchImpl?: typeof fetch;
  readonly telegram?: Partial<TelegramConfig>;
}

interface Candidate {
  readonly alias: string;
  readonly group: GroupSettings;
}

interface BuiltGroup extends Candidate {
  readonly items: readonly Item[];
}

/** Always fails, so snapshot-only tests and offline runs perform no network I/O. */
const noNetwork = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export async function run(config: RunConfig, deps: RunDeps): Promise<RunOutcome> {
  const lines: string[] = [];
  try {
    const exitCode =
      config.mode === 'live' ? await deliver(config, deps, lines) : await plan(config, deps, lines);
    return { exitCode, lines };
  } catch (error) {
    lines.push(`run failed: ${describe(error)}`);
    return { exitCode: 1, lines };
  }
}

/** Work out what each group is sent, then show it or claim it. */
async function plan(config: RunConfig, deps: RunDeps, lines: string[]): Promise<number> {
  const today = singaporeDate(deps.now);
  const target = resolveTargetMonth({ now: deps.now, override: config.targetMonth });
  const month = monthKey(target);
  lines.push(`target month: ${formatMonthLabel(target.year, target.month)}`);
  if (config.mode === 'prepare' && month < today.slice(0, 7)) {
    throw new Error(`${month} is already over, so its polls cannot be sent`);
  }

  const problems: string[] = [];
  const record = loadDeliveryRecord(deps.deliveryPath);
  const candidates = selectGroups(config, deps, { today, month, record, lines, problems });
  const built = await buildGroups(config, deps, { today, target, candidates, lines, problems });

  if (config.mode === 'preview') {
    for (const { alias, group, items } of built) {
      lines.push(`== ${alias} (${group.style}, sends on day ${group.sendDay}) ==`);
      for (const item of items) lines.push(...describeItem(item));
    }
    lines.push(...problems.map((problem) => `problem: ${problem}`));
    lines.push('preview only — no Telegram request was made.');
    return problems.length > 0 ? 1 : 0;
  }

  const { claimId } = config;
  if (!claimId) throw new Error('--prepare requires a claim id');

  let updated = record;
  const groups: { alias: string; items: Item[] }[] = [];
  for (const { alias, items } of built) {
    const targets = items.map((item) => ({ alias, kind: item.kind }));
    const prepared = prepareClaims(updated, month, targets, claimId, config.force);
    if (prepared.blocked.length > 0) {
      problems.push(outstanding(alias, month, prepared.blocked));
      continue;
    }
    const claimed = new Set(prepared.claimed.map((entry) => entry.kind));
    if (claimed.size === 0) {
      lines.push(`${alias}: already delivered for ${month}`);
      continue;
    }
    updated = prepared.record;
    groups.push({ alias, items: items.filter((item) => claimed.has(item.kind)) });
    lines.push(`${alias}: prepared ${[...claimed].join(', ')}`);
  }

  if (updated !== record) saveDeliveryRecord(updated, deps.deliveryPath);
  saveOutbox({ claimId, month, groups, problems }, deps.outboxPath);
  lines.push(...problems.map((problem) => `problem: ${problem}`));
  if (groups.length === 0) lines.push('nothing to send');
  // With work to send, the problems travel in the outbox and fail the send step
  // instead: failing here would stop the healthy groups. (005 R22)
  return problems.length > 0 && groups.length === 0 ? 1 : 0;
}

const outstanding = (
  alias: string,
  month: string,
  entries: readonly { readonly kind: string }[],
): string =>
  `${alias}: ${entries.map((entry) => entry.kind).join(', ')} for ${month} may or may not have ` +
  'been sent. Check the group, then follow the recovery steps in docs/USAGE.md';

/** Choose the groups this run is responsible for. (005 R17, R19, R22-R24, R39) */
function selectGroups(
  config: RunConfig,
  deps: RunDeps,
  context: {
    readonly today: string;
    readonly month: string;
    readonly record: DeliveryRecord;
    readonly lines: string[];
    readonly problems: string[];
  },
): Candidate[] {
  const { today, month, record, lines, problems } = context;
  const candidates: Candidate[] = [];

  for (const { alias } of config.destinations) {
    const group = deps.settings[alias];
    if (group) candidates.push({ alias, group });
    else if (config.narrowedGroups) problems.push(`${alias}: no settings, so nothing can be sent`);
    else lines.push(`${alias}: no settings, so nothing is sent`);
  }

  const selected = candidates.filter(({ alias, group }) => {
    if (config.mode === 'preview') return true;
    if (config.scheduled && !isDue(today, group.sendDay)) {
      lines.push(`${alias}: not due until day ${group.sendDay}`);
      return false;
    }
    // Recovery is deliberate and narrowed or forced; anything else must never
    // add to a month that already has entries, whatever style produced them.
    if (config.force || config.kinds || !isSettled(record, month, alias)) return true;
    const claimed = Object.entries(record[month]?.[alias] ?? {})
      .filter(([, entry]) => entry?.status === 'claimed')
      .map(([kind]) => ({ kind }));
    if (claimed.length > 0) problems.push(outstanding(alias, month, claimed));
    else lines.push(`${alias}: already delivered for ${month}`);
    return false;
  });

  if (!config.narrowedGroups) {
    const reachable = new Set(config.destinations.map((destination) => destination.alias));
    for (const [alias, group] of Object.entries(deps.settings)) {
      if (reachable.has(alias)) continue;
      const message = `${alias}: has settings but no chat ID in TELEGRAM_DESTINATIONS`;
      if (config.mode === 'preview') lines.push(message);
      else if (!config.scheduled || isDue(today, group.sendDay)) problems.push(message);
    }
  }
  return selected;
}

/** Build every selected group, keeping one group's failure away from the rest. */
async function buildGroups(
  config: RunConfig,
  deps: RunDeps,
  context: {
    readonly today: string;
    readonly target: YearMonth;
    readonly candidates: readonly Candidate[];
    readonly lines: string[];
    readonly problems: string[];
  },
): Promise<BuiltGroup[]> {
  const { today, target, candidates, lines, problems } = context;
  if (candidates.length === 0) return [];

  // The holiday source is optional and slow, so it is only consulted when a
  // group being sent actually depends on it. (005 R18)
  const holidays = candidates.some(({ group }) => group.holidays.enabled)
    ? await loadHolidays(config, deps, target)
    : { covered: true, dates: [] };
  if ('warning' in holidays && holidays.warning) lines.push(`warning: ${holidays.warning}`);

  const built: BuiltGroup[] = [];
  let anyMatched = false;
  for (const { alias, group } of candidates) {
    try {
      const result = buildGroupPolls({ target, group, holidays, today });
      const items = result.items.filter((item) => config.kinds?.includes(item.kind) ?? true);
      if (result.degraded) {
        problems.push(`${alias}: no holiday data for ${target.year}, so holidays were left out`);
      }
      if (items.length === 0) {
        lines.push(`${alias}: nothing to send for ${monthKey(target)}`);
        continue;
      }
      anyMatched = true;
      built.push({ alias, group, items });
    } catch (error) {
      problems.push(`${alias}: ${describe(error)}`);
    }
  }
  if (config.kinds && !anyMatched && problems.length === 0) {
    problems.push(`no selected group is sent ${config.kinds.join(', ')}`);
  }
  return built;
}

async function loadHolidays(
  config: RunConfig,
  deps: RunDeps,
  target: YearMonth,
): Promise<HolidayResult> {
  if (!config.offline) {
    return resolveHolidays({
      target,
      snapshot: deps.snapshot,
      fetchImpl: deps.holidayFetchImpl ?? noNetwork,
    });
  }
  return coversYear(deps.snapshot, target.year)
    ? {
        covered: true,
        source: 'snapshot',
        dates: holidaysInMonth(deps.snapshot, target.year, target.month),
      }
    : {
        covered: false,
        source: 'none',
        dates: [],
        warning: `committed snapshot does not cover ${target.year}`,
      };
}

function describeItem(item: Item): string[] {
  return item.type === 'poll'
    ? [`[poll: ${item.kind}] ${item.question}`, ...item.options.map((option) => `  - ${option}`)]
    : [`[message: ${item.kind}] ${item.text}`];
}

/** Send exactly what this run prepared, group by group. (005 R21, R22) */
async function deliver(config: RunConfig, deps: RunDeps, lines: string[]): Promise<number> {
  const { claimId } = config;
  if (!claimId) throw new Error('--live requires a claim id');
  const outbox = loadOutbox(deps.outboxPath, claimId);
  const problems = [...outbox.problems];

  for (const group of outbox.groups) {
    try {
      lines.push(await deliverGroup(config, deps, outbox, group, claimId, problems));
    } catch (error) {
      // Stop this group: an ambiguous outcome needs a person to look at it.
      // The others have their own claims and are unaffected.
      problems.push(`${group.alias}: ${describe(error)}`);
    }
  }

  if (outbox.groups.length === 0) lines.push('nothing to send');
  lines.push(...problems.map((problem) => `problem: ${problem}`));
  return problems.length > 0 ? 1 : 0;
}

async function deliverGroup(
  config: RunConfig,
  deps: RunDeps,
  { month }: Outbox,
  { alias, items }: Outbox['groups'][number],
  claimId: string,
  problems: string[],
): Promise<string> {
  const destination = config.destinations.find((candidate) => candidate.alias === alias);
  if (!destination) throw new Error('no chat ID in TELEGRAM_DESTINATIONS');

  let record = loadDeliveryRecord(deps.deliveryPath);
  const targets = items.map((item) => ({ alias, kind: item.kind }));
  const owned = claimsForRun(record, month, targets, claimId);
  if (owned.blocked.length > 0 || owned.missing.length > 0) {
    throw new Error('delivery blocked: every poll must be claimed by this run');
  }

  const sendable = new Set(owned.sendable.map((target) => target.kind));
  const telegram: TelegramConfig = { token: config.token, ...deps.telegram };
  for (const item of items) {
    if (!sendable.has(item.kind)) continue;
    const reply =
      item.type === 'poll'
        ? await sendPoll(telegram, destination.chatId, item)
        : await sendMessage(telegram, destination.chatId, item.text);
    record = markDelivered(record, month, alias, item.kind, claimId);
    saveDeliveryRecord(record, deps.deliveryPath);
    if (item.type !== 'poll') continue;
    // Only after the delivery is on record, and never able to undo it: a
    // missing registration costs a calendar entry, a resend splits the votes.
    try {
      registerPoll(deps.registrationsPath, { alias, month }, item, reply);
    } catch (error) {
      problems.push(
        `${alias}: ${item.kind} was sent, but its votes cannot be read: ${describe(error)}`,
      );
    }
  }
  return sendable.size === 0
    ? `${alias}: already delivered for ${month}`
    : `${alias}: delivered ${[...sendable].join(', ')}`;
}
