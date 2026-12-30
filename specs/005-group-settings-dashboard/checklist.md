---
work: 005-group-settings-dashboard
workflow: new-feature
status: in-progress
updated: 2026-12-30
links: { spec: spec.md, plan: plan.md, tasks: tasks.md }
---

# Checklist — Per-group poll settings and dashboard

Read on entry; resume from the first unchecked step. Every tick carries
evidence. Decisions are appended, never rewritten.

## Decisions

- 2026-12-29 Product decisions are recorded in spec.md.
- 2026-12-29 Split into 004 (holiday fix) and 005 (settings and dashboard) so the
  fix can ship before the 25 January 2027 run. 005 builds on 004.
- 2026-12-29 The owner added the on-demand send (R36-R42) after the first pass.
- 2026-12-29 The owner approved committing the spec folders to local main.
- 2026-12-30 Built in two merges: A, the settings, poll rules and daily job; B, the
  dashboard. 006 vote collection goes between them so February's votes are caught.
- 2026-12-30 Prepare hands finished polls to live through a gitignored
  `.outbox.json` rather than rebuilding them (R21).

## Worktree

- path: C:/Users/65876/Documents/tt-tele-poll/.worktrees/005-group-settings-dashboard
- branch: feature/005-group-settings-dashboard
- base branch: main (protected), base commit 64ee14b

## Steps

- [x] Frame known and unknown (evidence: source, specs 001-002 and docs read)
- [x] Clarification loop (evidence: one round, owner answered on 2026-12-29)
- [x] Testable requirements and acceptance criteria (evidence: spec.md, 42 requirements, 30 criteria)
- [x] Consistency pass (evidence: 8/8, 2 fixes: R7 date-range format made exact; re-run after the manual-send addition, scheduled-only wording of R19 closed by R39; every requirement maps to a criterion)
- [x] Persist: commit the spec files (evidence: commit 92a4620 on local main, owner-approved)

### Increment A: settings, poll rules, daily job

- [x] Move date and wording rules to site/rules (evidence: 110 tests pass)
- [x] Observe failing tests (evidence: 19 rule tests, then 24 job tests, failed first)
- [x] Implement (evidence: `npm test` 121 pass, 0 fail; lint and typecheck exit 0)
- [x] `main` output unchanged (evidence: test/fixtures/main-before-005.json, three months)
- [x] Dry scheduled run on the real delivery record sends nothing (evidence: exit 0,
  both groups already delivered for 2027-01, state unchanged)
- [x] README, docs/USAGE.md, AGENTS.md updated
- [x] Merge increment A into main (evidence: merge b9f07fb, owner-approved; GitHub CI
  passed; GitHub preview for 2027-02 correct, nothing posted)
- [x] Weekly group `cf` added to the settings (evidence: 1fe49e5, on the 006 branch)

### Increment B: dashboard

- [ ] R25-R34, R36, R38, R40, R41 and the dashboard part of R35

## Handback

- state: increment A live. Increment B, the dashboard, waits for 006 collection.
