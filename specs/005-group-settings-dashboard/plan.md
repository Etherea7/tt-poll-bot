---
id: 005-group-settings-dashboard
spec: spec.md
updated: 2026-12-30
---

# Implementation plan — Per-group poll settings and dashboard

## Approach

- `site/rules/*.js`: pure, browser-loadable rules (dates, wording, poll building,
  settings validation, scheduling). JSDoc types, checked by `tsc`.
- `settings/groups.json`: the settings file, seeded from the previous constants.
- `src/run.ts`: select due groups, build, claim, save an outbox; live sends the outbox.
- `site/`: a static page importing the same rules and calling the GitHub REST API.

Rejected: rewriting the cron expression per group (needs workflow-write access and
cannot catch up a dropped run); a hosted backend (single editor, owner decision).

## Test strategy

`npm test`, `npm run lint`, `npm run typecheck`, `npm run snapshot:check`. Output for
`main` is pinned by a fixture captured before the change.

## Risks

- Editing the live job shortly before 25 January: covered by the fixture and a dry run
  on the real delivery record.
- A style switch causing a second set: any entry settles the month (R19).
