---
work: 006-attendance-calendar
workflow: new-feature
status: awaiting-human
updated: 2026-12-30
links: { spec: spec.md, plan: plan.md, tasks: tasks.md }
---

# Checklist — Attendance calendar in the dashboard

Read on entry; resume from the first unchecked step.

## Decisions

- 2026-12-29 Product decisions are recorded in spec.md.
- 2026-12-30 The owner approved creating the private repository
  `Etherea7/tt-poll-votes`; it exists.
- 2026-12-30 Built in two merges: A, collection; B, the calendar, with the dashboard.

## Worktree

- path: C:/Users/65876/Documents/tt-tele-poll/.worktrees/006-attendance-calendar
- branch: feature/006-attendance-calendar
- base branch: main (protected), base commit b9f07fb

## Steps

- [x] Frame known and unknown (evidence: earlier branch, its decision record and spec read)
- [x] Clarification loop (evidence: owner chose the private store on 2026-12-29)
- [x] Testable requirements and consistency pass (evidence: 24 requirements, 13 criteria, all mapped)
- [x] Persist (evidence: committed on feature/005-group-settings-dashboard)

### Increment A: collection

- [x] Isolated worktree and branch (evidence: baseline 121 pass)
- [x] Observe failing tests (evidence: 18 new tests failed on stubs first)
- [x] Implement (evidence: `npm test` 139 pass, 0 fail; lint, typecheck, snapshot:check exit 0)
- [x] Privacy check against the real repositories (evidence: tt-poll-votes accepted,
  tt-poll-bot refused as public)
- [x] README, docs/USAGE.md, AGENTS.md updated
- [ ] Deploy key and `VOTES_DEPLOY_KEY` secret in place
- [ ] Merge into main
- [ ] First run on GitHub writes `votes.json` to the private repository

### Increment B: calendar

- [ ] R15-R23 and the dashboard token part of R24

## Loop log

- attempt 1/3: implement A1-A3 | result: green after giving two old fixtures a real reply

## Handback

- state: increment A complete on the feature branch.
- next step: the owner sets up the key, decides whether `cf` gets January's polls, and
  confirms the merge. Merging before 1 January 2027 sends `cf` January's polls.
