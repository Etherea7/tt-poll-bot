---
work: 004-holiday-precedence
workflow: plan
status: awaiting-human
updated: 2026-12-29
links: { spec: spec.md, plan: null, tasks: null }
---

# Checklist — Public holidays take precedence over weekday polls

Read on entry; resume from the first unchecked step. Every tick carries
evidence. Decisions are appended, never rewritten.

## Decisions

- 2026-12-29 Product decisions are recorded in spec.md.
- 2026-12-29 Split into 004 (holiday fix) and 005 (settings and dashboard) so the
  fix can ship before the 25 January 2027 run. 005 builds on 004.

## Steps

- [x] Frame known and unknown (evidence: source, specs 001-002 and docs read)
- [x] Clarification loop (evidence: one round, owner answered on 2026-12-29)
- [x] Testable requirements and acceptance criteria (evidence: spec.md, 6 requirements, 7 criteria)
- [x] Consistency pass (evidence: 8/8, no fixes needed; every requirement maps to a criterion)
- [ ] Persist: commit the spec files

## Handback

- state: spec ready, files uncommitted in the main working tree.
- reason: the checked-out branch is main, which is protected; committing needs the
  owner's confirmation.
- suggested next step: confirm the docs-only commit, then run wf-feature on 004, before 25 January 2027.
