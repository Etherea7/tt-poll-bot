---
work: 005-group-settings-dashboard
workflow: plan
status: awaiting-human
updated: 2026-12-29
links: { spec: spec.md, plan: null, tasks: null }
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

## Steps

- [x] Frame known and unknown (evidence: source, specs 001-002 and docs read)
- [x] Clarification loop (evidence: one round, owner answered on 2026-12-29)
- [x] Testable requirements and acceptance criteria (evidence: spec.md, 42 requirements, 30 criteria)
- [x] Consistency pass (evidence: 8/8, 2 fixes: R7 date-range format made exact; re-run after the manual-send addition, scheduled-only wording of R19 closed by R39; every requirement maps to a criterion)
- [ ] Persist: commit the spec files

## Handback

- state: spec ready, files uncommitted in the main working tree.
- reason: the checked-out branch is main, which is protected; committing needs the
  owner's confirmation.
- suggested next step: confirm the docs-only commit, then run wf-feature on 005 once 004 is merged.
