---
id: 004-holiday-precedence
spec: spec.md
updated: 2026-12-29
---

# Implementation plan — Public holidays take precedence over weekday polls

## Approach

Reverse the filter in `buildPolls` (`src/polls.ts`): keep every supplied holiday
and remove those dates from the Friday, Saturday and Sunday lists. Rejected:
filtering in `run.ts`, which would let `--only` change a poll's options (R5).

## Files to touch

| Path | Change | Risk |
|---|---|---|
| src/polls.ts | reverse precedence | holiday poll grows; the 12-option guard still applies |
| test/polls.test.ts, test/run.test.ts | new oracles, superseded test replaced | low |
| README.md, docs/USAGE.md, AGENTS.md, 001 spec | describe the new rule | low |

## Test strategy

- Green: `npm test`, `npm run lint`, `npm run typecheck`, `npm run snapshot:check`.
- Regression: the full suite, 105 tests before the change.

## Delegation plan

None; the change is a few lines.
