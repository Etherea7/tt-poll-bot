# Usage and rollout

The bot is a short-lived GitHub Actions job. Preview is the default; live
delivery is a two-phase operation that pushes durable claims before Telegram is
contacted.

## Runtime configuration

| Variable | GitHub location | Purpose |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Actions **secret** | BotFather token. Required only by `--live`. |
| `TELEGRAM_DESTINATIONS` | Actions **variable** | Comma-separated `alias=chatId` allow-list. |
| `VOTES_DEPLOY_KEY` | Actions **secret** | Write key for the private vote repository only. |

Use a stable lowercase alias beginning with a letter; digits and hyphens may
follow. For one test group:

```text
test=-1001234567890
```

For multiple groups:

```text
test=-1001234567890,club=-1009876543210
```

Aliases are committed in delivery state; numeric chat IDs and the bot token are
not. Aliases and IDs must both be unique.

## CLI modes and flags

Running with no mode flag is a preview. The workflow manages prepare/live mode;
do not run `--live` locally during normal testing.

| Flag | Effect |
|---|---|
| `--preview` | Explicit preview; no Telegram request or state mutation |
| `--prepare --claim ID` | Build all payloads and write pre-send claims |
| `--live --claim ID` | Deliver only claims owned by the same ID |
| `--month YYYY-MM` | Override the target month |
| `--only fridays,week-1,holidays` | Narrow poll kinds |
| `--scheduled` | With `--prepare`: only groups whose send day has come |
| `--to test,club` | Narrow configured destination aliases |
| `--force` | In prepare mode only, explicitly replace selected state |
| `--offline` | Use the committed holiday snapshot without a live fetch |

Unknown, repeated, missing, and empty flags are rejected before network
activity. `--force` should be used only after inspecting the selected group and
kind; combine it with both `--to` and `--only` for recovery.

### Local preview

PowerShell:

```powershell
$env:TELEGRAM_DESTINATIONS='test=-1001234567890'
node src/main.ts --month 2026-11 --offline
```

Bash:

```bash
TELEGRAM_DESTINATIONS='test=-1001234567890' node src/main.ts --month 2026-11 --offline
```

No token is required. Omit `--offline` to exercise data.gov.sg without
contacting Telegram.

## Group settings

`settings/groups.json` maps each alias to its send day (1-28), style, selected
weekdays, and holiday setting. README.md describes every field. The file is
validated as a whole: one invalid group stops the run before any claim, with a
message naming the group, the day, the count and the maximum.

A group needs both a chat ID in `TELEGRAM_DESTINATIONS` and an entry here. A chat ID
without settings is logged and sent nothing. Settings without a chat ID fail the
run once that group is due, while other groups are still sent.

## Dashboard

`site/` is published unchanged to <https://etherea7.github.io/tt-poll-bot/> by `pages.yml`
on every push to `main` that touches it. Once per repository, set **Settings → Pages →
Source** to **GitHub Actions**.

- It reads settings, delivery and registration files through the GitHub API when opened.
  Without a token that is limited to 60 requests an hour; opening the page uses four.
- Previews and checks use the same modules as the job (`site/rules/`).
- Saving commits only `settings/groups.json` to `main`, and is refused if the file changed
  since the page was opened.
- Sending dispatches **Monthly polls** for one group and month. `force` is set only after
  the owner confirms a repeat. "Sent" is shown only once `state/delivered.json` says so.
- A new group also needs its chat ID in `TELEGRAM_DESTINATIONS`.

The token is fine-grained: only `tt-poll-bot` and `tt-poll-votes`, Contents and Actions read
and write, with an expiry. It is kept in the browser's local storage and sent only to
`api.github.com`. Every page under `etherea7.github.io` shares that storage, so do not
publish code you don't trust there. To revoke it, use **Remove token** in the dashboard and
delete it on GitHub.

To try the page locally, serve `site/` with any static file server.

## Poll output

Polls are non-anonymous and multi-select, and end with `cmi` so a member who cannot
make any session is distinguishable from one who has not voted.

| Poll | Kind | Question | Example option |
|---|---|---|---|
| Monthly, one timing | `fridays` | `Friday TT Sessions @ <venue>, 7-10pm` | `4 Sep` |
| Monthly, two timings | `saturdays` | `Saturday TT Sessions @ <venue>` | `5 Sep, 10am-12pm` |
| Weekly | `week-1` | `TT Sessions, 5-7 Mar` | `Fri 5 Mar, 7-10pm` |
| Holidays | `holidays` | `Public Holiday TT Sessions` | `15 Sep, AM` |

Weeks run Monday to Sunday and stop at the month's edges, so a month can have up to
six and no date is polled in two months.

With holidays on, a holiday is offered only in the holiday poll. A covered month
without holidays gets an informational message. If neither source covers the year,
every date stays in its ordinary poll and the run exits non-zero. With holidays off,
holidays are ordinary dates and nothing is announced.

Of the 12 options Telegram allows, `cmi` spends one. That leaves 2 timings for a
monthly weekday (5 x 2 + 1 = 11), 11 timings across a weekly group's days, and 2 for
holidays. Six holidays in one month would still overflow; that group is then not
sent, and the busiest month in the committed snapshot has five.

## Scheduling

The workflow runs daily at 09:17 `Asia/Singapore`, usually hours later in practice. A
group is due from its send day to the end of the month, so a dropped run is caught up
the next day. Polls cover the following month.

A group with any entry for the target month in `state/delivered.json` is settled:
scheduled runs, and manual runs that are neither forced nor narrowed with `--only`,
send it nothing more. Changing its settings therefore affects the next month. While a
settled group still has a `claimed` entry, each due day's run fails and names it.

Manual runs ignore send days, refuse months already over, and leave out past dates of
the current month.

## Holiday data ingestion

The source is the MOM-managed consolidated public-holiday dataset on
data.gov.sg. The adapter initiates a download, polls for a signed CSV, and then
downloads it. Every request has a 30-second timeout. Dataset API calls are at
least five seconds apart, matching the unauthenticated limit of two calls per
ten seconds; HTTP 429 also honours `retry_after`.

The committed `data/holidays.json` snapshot is used when the live source fails,
is invalid, or does not cover the target year. Observed dates are copied from
MOM and never calculated: in 2022 the Labour Day substitute was Tuesday 3 May,
not the following Monday.

Before deployment:

```bash
npm run snapshot:check
```

The current snapshot contains 104 rows through December 2027. Refresh only when
the check is approaching failure or MOM publishes new years:

```bash
npm run snapshot:refresh
npm test
npm run snapshot:check
```

Review the entire snapshot diff before committing it. A refresh is data
ingestion, not an unattended workflow mutation.

## At-most-once delivery state

`state/delivered.json` stores month, destination alias, kind, and status:

```json
{
  "2026-11": {
    "test": {
      "fridays": { "status": "delivered", "claimId": "12345-1" },
      "saturdays": { "status": "claimed", "claimId": "12345-1" }
    }
  }
}
```

The monthly workflow performs this sequence:

1. Build every due group's polls, write claims, and save the finished polls to
   `.outbox.json` on the runner.
2. Commit and push those claims.
3. Send exactly those saved polls, if this workflow still owns their claims.
   Settings merged in the meantime have no effect. A failure stops that group only.
4. Mark each exact alias/kind delivered after Telegram success.
5. Commit and push delivered state even when a later send fails.

If step 2 fails, step 3 never runs. If Telegram or the final push has an
ambiguous outcome, the already-pushed claim blocks future automatic delivery.
This intentionally prefers a missed poll and operator review over a duplicate
that splits votes.

### Recovering a claimed item

When a run reports an existing or stale claim:

1. Read the month/alias/kind in `state/delivered.json`.
2. Inspect that Telegram group to determine whether the poll or message landed.
3. If it definitely did **not** land, manually dispatch that month with
   `preview=false`, `to=<alias>`, `only=<kind>`, and `force=true`.
4. If it **did** land, change only that entry from `claimed` to `delivered`,
   preserving its `claimId`, and merge that state correction through the normal
   protected-branch process.

Never use an unscoped force retry after an ambiguous result.

## Vote collection

**Vote collection** (`vote-collection.yml`) runs hourly and copies votes from Telegram
into `votes.json` in the private repository `Etherea7/tt-poll-votes`. It never posts.

- When a poll is sent, `state/registrations.json` records its ID and which session each
  option means. That file is public and holds nothing about people.
- Names, Telegram user IDs, votes and options added by members exist only in the
  private repository. The public log shows counts and poll IDs.
- Before contacting Telegram, each run checks as an anonymous visitor that the vote
  repository is not public, and stops if it is or if that cannot be confirmed.
- Votes for a poll that is not registered are kept, and count once it is.
- Votes and names are deleted 60 days after their month ends. The private repository's
  Git history still holds older versions.

### Setting up the store

1. Create a **private** repository and set its name as `VOTES_REPOSITORY` in
   `vote-collection.yml`.
2. In Git Bash, create a key that can write to that repository only, store the private
   half as an Actions secret here, and delete the local copies:

   ```bash
   ssh-keygen -q -t ed25519 -N "" -C "vote collection" -f votes_key
   gh repo deploy-key add votes_key.pub -R Etherea7/tt-poll-votes --allow-write --title "vote collection"
   gh secret set VOTES_DEPLOY_KEY -R Etherea7/tt-poll-bot < votes_key
   rm votes_key votes_key.pub
   ```

3. Dispatch **Vote collection** once and check that `votes.json` appears in the private
   repository.

### When collection fails

Telegram keeps unread votes for 24 hours. A failed run loses nothing if a later run
succeeds within that time. After a longer outage the missed votes are gone; members can
vote again to restore them, since each new vote carries their whole selection.

Nothing else may call `getUpdates` or set a webhook for this bot: Telegram allows one
reader, and the other gets HTTP 409.

A poll reported as "was sent, but its votes cannot be read" was delivered normally. Do
not resend it; its votes are kept under its poll ID in the private repository.

## Deployment and live test-group rollout

1. Create a bot with BotFather and save its token outside the repository.
2. Add the bot to a dedicated test group. Allow it to send messages and polls.
3. Before vote collection is enabled, send a command addressed to the bot in the group, then use the official
   Bot API `getUpdates` method from a private terminal session to identify the
   group's negative numeric chat ID. Do not paste the response into an issue or
   commit.
4. In GitHub repository settings, add Actions secret `TELEGRAM_BOT_TOKEN` and
   Actions variable `TELEGRAM_DESTINATIONS=test=<negative-chat-id>`.
5. Under Actions settings, grant the workflow token read/write repository
   permission. Ensure the default-branch rules allow the Actions bot to push
   the small `state/` commits; the pre-send push safely stops delivery if they
   do not.
6. Keep only the test alias configured. Run CI and require green tests, lint,
   typecheck, and snapshot freshness.
7. Dispatch **Monthly polls** for a future unused month with `preview=true`.
   Verify all wording, dates, slot combinations, deduplication, and that no
   state file changed.
8. Dispatch the same month with `preview=false`. Watch the workflow order:
   prepared-claim push must succeed before **Send claimed polls** starts.
9. In Telegram, verify exactly the previewed items (including a no-holiday notice
   where appropriate), named voters, multi-select, the trailing `cmi` option on every
   poll, and Saturday add-option behaviour.
10. In GitHub, verify `state/delivered.json` contains only alias `test`, all
    expected kinds are `delivered`, and no numeric chat ID appears in the file.
11. Dispatch the same live month again. It must report nothing to prepare/send
    and create no duplicate Telegram item.
12. Enable the schedule only after the replay check. Add another group later by
    appending a new alias mapping and its entry in `settings/groups.json`, previewing with `to=<new-alias>`, and repeating
    the live test for that alias before including it in scheduled runs.

Also enable GitHub Actions failure notifications for the repository. A non-zero
exit is the operator signal for uncovered holiday data, a blocked claim,
configuration/build failure, or Telegram failure.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Previewed, prepared, delivered, or nothing selected remains |
| 1 | Uncovered holiday data, stale claim, invalid input/build, transport failure, or a sent poll that could not be registered for votes |
