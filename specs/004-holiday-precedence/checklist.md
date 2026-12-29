---
work: 004-holiday-precedence
workflow: new-feature
status: awaiting-human
updated: 2026-12-29
links: { spec: spec.md, plan: plan.md, tasks: tasks.md }
---

# Checklist — Public holidays take precedence over weekday polls

Read on entry; resume from the first unchecked step. Every tick carries
evidence. Decisions are appended, never rewritten.

## Decisions

- 2026-12-29 Product decisions are recorded in spec.md.
- 2026-12-29 Split into 004 (holiday fix) and 005 (settings and dashboard) so the
  fix can ship before the 25 January 2027 run. 005 builds on 004.
- 2026-12-29 The option-ceiling test used 1 May (a Friday) as a holiday under the
  superseded 001 R7. Its holiday moved to 12 May; its assertions are unchanged.

## Worktree

- path: C:/Users/65876/Documents/tt-tele-poll/.worktrees/004-holiday-precedence
- branch: feature/004-holiday-precedence
- base branch: main (protected)
- base commit: b6a4e680cf9377cdcc55ca4509bade2f0c391658

## Steps

- [x] Frame known and unknown (evidence: source, specs 001-002 and docs read)
- [x] Clarification loop (evidence: one round, owner answered on 2026-12-29)
- [x] Testable requirements and acceptance criteria (evidence: spec.md, 6 requirements, 7 criteria)
- [x] Consistency pass (evidence: 8/8, no fixes needed; every requirement maps to a criterion)
- [x] Persist: commit the spec files (evidence: commit 92a4620 on local main, owner-approved)

### Implementation

- [x] Validate spec and gather context (evidence: spec ready; seam is `buildPolls`)
- [x] Isolated worktree and branch (evidence: baseline `npm test` 105 pass)
- [x] plan.md and tasks.md
- [x] Observe failing tests (evidence: `npm test` 105 pass, 4 fail: AC1, AC2, AC3, AC6;
  the AC5 guard passed at once because that behaviour already existed)
- [x] Implement (evidence: `npm test` 109 pass, 0 fail)
- [x] Docs and final validation (evidence: test, lint, typecheck, snapshot:check exit 0)
- [x] Commit (evidence: 3fb9a45)
- [ ] Merge into main and verify

## Loop log

- attempt 1/3: reverse holiday/weekday precedence | result: green

## Handback

- state: complete on the feature branch; a trial merge into main at b6a4e68
  had no conflicts and passed all four gates, then was discarded.
- next step: the owner confirms merging feature/004-holiday-precedence into main and
  pushing main, before 25 January 2027.
