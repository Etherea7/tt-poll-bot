---
id: 006-attendance-calendar
spec: spec.md
updated: 2026-12-30
---

# Implementation plan — Attendance calendar in the dashboard

## Approach

- `src/registrations.ts`: records each sent poll in the public state, after its
  delivery is saved, so it cannot affect delivery.
- `src/votes.ts`: pure rules for applying Telegram updates and forgetting old votes.
- `src/private-store.ts`: the privacy check, and load, commit and push of `votes.json`.
- `src/collect.ts`: one page at a time: apply, prune, push, then ask for the next.
- `vote-collection.yml`: hourly, own concurrency group, no `npm ci`.
- Calendar (R15-R23): with the dashboard, 005 increment B.

Rejected: merging the old `feature/004-attendance-roster` branch (roster message, votes
in the public state, votes for unregistered polls dropped). Its update handling is reused.

## Test strategy

`npm test`, `npm run lint`, `npm run typecheck`, `npm run snapshot:check`. Push and
failure cases run against real local Git repositories.

## Risks

- The deploy key and `getUpdates` can only be proven on GitHub: dispatch once after merge.
