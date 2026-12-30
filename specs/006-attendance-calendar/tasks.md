---
id: 006-attendance-calendar
spec: spec.md
plan: plan.md
updated: 2026-12-30
---

# Tasks — Attendance calendar in the dashboard

| # | Task | Verifies | Tests |
|---|---|---|---|
| A1 | Register sent polls | R1-R3 | test/run.test.ts |
| A2 | Apply and forget votes | R5-R7, R10, R19 (storage) | test/votes.test.ts |
| A3 | Collect, push, privacy check, workflow | R4, R8, R9, R11-R14 | test/collect.test.ts |
| A4 | Docs | R24 (except dashboard token) | review |
| B1 | Calendar in the dashboard | R15-R23 | with 005 increment B |
