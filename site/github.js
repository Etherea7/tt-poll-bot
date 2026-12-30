/** @typedef {import('./rules/settings.js').Settings} Settings */

const API = 'https://api.github.com';
export const REPOSITORY = 'Etherea7/tt-poll-bot';
export const VOTES_REPOSITORY = 'Etherea7/tt-poll-votes';
const SETTINGS_PATH = 'settings/groups.json';
const WORKFLOW = 'monthly-polls.yml';

export const RUNS_URL = `https://github.com/${REPOSITORY}/actions/workflows/${WORKFLOW}`;

/** @typedef {'token' | 'forbidden' | 'limit' | 'missing' | 'stale' | 'offline' | 'failed'} Reason */

/** A failure the page can explain; `reason` lets it choose what to offer next. */
export class GitHubError extends Error {
  /**
   * @param {Reason} reason
   * @param {string} message
   */
  constructor(reason, message) {
    super(message);
    this.name = 'GitHubError';
    this.reason = reason;
  }
}

/**
 * GitHub's own message is left out: these are more useful, and nothing the
 * server echoes can end up on screen.
 * @param {Response} response
 */
function failure({ status, headers }) {
  if (status === 401) {
    return new GitHubError('token', 'GitHub rejected your token. It may have expired.');
  }
  if (status === 429 || (status === 403 && headers.get('x-ratelimit-remaining') === '0')) {
    return new GitHubError(
      'limit',
      'GitHub’s hourly limit is used up. Try again within the hour, or add your token for a higher limit.',
    );
  }
  if (status === 403) {
    return new GitHubError(
      'forbidden',
      'Your token is not allowed to do this. It needs read and write access to Contents and Actions.',
    );
  }
  if (status === 404) return new GitHubError('missing', 'GitHub could not find this file.');
  if (status === 409) {
    return new GitHubError(
      'stale',
      'The settings were changed elsewhere after you opened this page. Nothing was saved.',
    );
  }
  return new GitHubError('failed', `GitHub answered with an error (${status}). Try again.`);
}

/**
 * Everything the page asks of GitHub. The token goes into one request header
 * and nowhere else. (005 R32)
 *
 * @param {{ fetchImpl: typeof fetch, getToken: () => string }} options
 */
export function createGitHub({ fetchImpl, getToken }) {
  /**
   * @param {string} path
   * @param {{ method?: string, accept?: string, body?: unknown }} [options]
   */
  async function request(
    path,
    { method = 'GET', accept = 'application/vnd.github+json', body } = {},
  ) {
    const token = getToken();
    /** @type {Response} */
    let response;
    try {
      response = await fetchImpl(`${API}/repos/${path}`, {
        method,
        // GitHub lets browsers reuse answers for a minute, long enough to miss
        // that polls have just been sent.
        cache: 'no-store',
        headers: {
          Accept: accept,
          'X-GitHub-Api-Version': '2026-03-10',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new GitHubError('offline', 'Could not reach GitHub. Check your connection.');
    }
    if (!response.ok) throw failure(response);
    return response;
  }

  /**
   * @param {string} repository
   * @param {string} path
   */
  const readJson = async (repository, path) =>
    (
      await request(`${repository}/contents/${path}`, { accept: 'application/vnd.github.raw+json' })
    ).json();

  /**
   * State files appear only once there is something to put in them.
   * @param {string} path
   */
  const readState = (path) =>
    readJson(REPOSITORY, path).catch((error) => {
      if (error instanceof GitHubError && error.reason === 'missing') return {};
      throw error;
    });

  return {
    /** @returns {Promise<{ settings: unknown, sha: string }>} */
    async readSettings() {
      const response = await request(`${REPOSITORY}/contents/${SETTINGS_PATH}`);
      const { content, sha } = await response.json();
      const bytes = Uint8Array.from(atob(content.replaceAll('\n', '')), (c) => c.charCodeAt(0));
      return { settings: JSON.parse(new TextDecoder().decode(bytes)), sha };
    },

    /**
     * Commit the settings file, refusing if it moved on since `sha`. (005 R30)
     * @param {Settings} settings
     * @param {string} sha
     * @param {string} message
     * @returns {Promise<string>} the new version
     */
    async saveSettings(settings, sha, message) {
      const bytes = new TextEncoder().encode(`${JSON.stringify(settings, null, 2)}\n`);
      const content = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
      const response = await request(`${REPOSITORY}/contents/${SETTINGS_PATH}`, {
        method: 'PUT',
        body: { message, content, sha, branch: 'main' },
      });
      return (await response.json()).content.sha;
    },

    /** @returns {Promise<Record<string, Record<string, import('./rules/schedule.js').GroupRecord>>>} */
    readDeliveries: () => readState('state/delivered.json'),

    /** @returns {Promise<import('../src/registrations.ts').Registrations>} */
    readRegistrations: () => readState('state/registrations.json'),

    /** @returns {Promise<{ holidays: import('./rules/holidays.js').HolidayRow[] }>} */
    readHolidays: () => readJson(REPOSITORY, 'data/holidays.json'),

    /** @returns {Promise<import('../src/votes.ts').VoteStore>} */
    readVotes: () => readJson(VOTES_REPOSITORY, 'votes.json'),

    /**
     * Ask GitHub to send one group its polls for one month. (005 R36, R39)
     * @param {{ alias: string, month: string, force: boolean }} request_
     * @returns {Promise<string>} where to watch the run
     */
    async send({ alias, month, force }) {
      const response = await request(`${REPOSITORY}/actions/workflows/${WORKFLOW}/dispatches`, {
        method: 'POST',
        body: {
          ref: 'main',
          inputs: { month, to: alias, preview: 'false', force: String(force) },
        },
      });
      const run = await response.json().catch(() => ({}));
      return typeof run.html_url === 'string' ? run.html_url : RUNS_URL;
    },
  };
}
