import { readFileSync } from 'node:fs';
import { parseSettings } from '../site/rules/settings.js';
import { parseConfig } from './config.ts';
import { DELIVERY_PATH } from './delivery.ts';
import { OUTBOX_PATH } from './outbox.ts';
import { REGISTRATIONS_PATH } from './registrations.ts';
import { run } from './run.ts';
import { parseSnapshot } from './snapshot.ts';

/**
 * Entry point.
 *
 * Scheduled runs execute daily, target the following month, and prepare only the
 * groups whose send day has come. Manual dispatch may override the month, narrow
 * the scope, or explicitly deliver what its own run identifier prepared.
 */

const SNAPSHOT_PATH = 'data/holidays.json';
const SETTINGS_PATH = 'settings/groups.json';

let exitCode = 0;

try {
  const config = parseConfig(process.env, process.argv.slice(2));
  const snapshot = parseSnapshot(JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8')));

  const outcome = await run(config, {
    now: new Date(),
    snapshot: snapshot.holidays,
    settings: parseSettings(JSON.parse(readFileSync(SETTINGS_PATH, 'utf8'))),
    deliveryPath: DELIVERY_PATH,
    outboxPath: OUTBOX_PATH,
    registrationsPath: REGISTRATIONS_PATH,
    // Omitted when offline so holidays resolve from the snapshot alone.
    ...(config.offline ? {} : { holidayFetchImpl: fetch }),
  });

  for (const line of outcome.lines) {
    console.log(line);
  }
  exitCode = outcome.exitCode;
} catch (error) {
  // Configuration, settings and snapshot failures land here, before any Telegram
  // request has been issued. (R24)
  console.error(`run failed: ${error instanceof Error ? error.message : String(error)}`);
  exitCode = 1;
}

process.exit(exitCode);
