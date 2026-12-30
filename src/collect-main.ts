import { collect } from './collect.ts';
import { REGISTRATIONS_PATH } from './registrations.ts';

/** Entry point of the hourly vote collection. It can read votes, never post. */

const required = (name: string): string => {
  const value = (process.env[name] ?? '').trim();
  if (value === '') throw new Error(`${name} is required`);
  return value;
};

try {
  const { exitCode, lines } = await collect({
    now: new Date(),
    repository: required('VOTES_REPOSITORY'),
    storeDir: required('VOTES_DIR'),
    registrationsPath: REGISTRATIONS_PATH,
    telegram: { token: required('TELEGRAM_BOT_TOKEN') },
    webFetch: fetch,
  });
  for (const line of lines) console.log(line);
  process.exitCode = exitCode;
} catch (error) {
  console.error(`collection failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
