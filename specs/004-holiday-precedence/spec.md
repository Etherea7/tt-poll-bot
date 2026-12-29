---
id: 004-holiday-precedence
title: Public holidays take precedence over weekday polls
status: ready
created: 2026-12-29
updated: 2026-12-29
parent: 001-monthly-telegram-polls
children: []
related: [005-group-settings-dashboard]
---

# Public holidays take precedence over weekday polls

## Problem

When a public holiday falls on a Friday, Saturday or Sunday, its date appears in
that weekday's poll and is dropped from the holiday poll. If every holiday in
the month falls on such a day, the bot also announces that there are no public
holidays, which is false. January 2027 previews this way: 1 Jan is offered as an
ordinary Friday, followed by "No public holidays in January 2027."

## Goals

- A public holiday is offered in the holiday poll, whatever weekday it falls on.
- The no-holidays message is only ever posted when it is true.
- The fix is live before the scheduled run of 25 January 2027.

## Non-goals

- Per-group settings, weekly polls, configurable timings (005).
- Correcting or re-posting polls already delivered, including January 2027.
- Any change to poll wording, time slots, or delivery state.

## Requirements

- R1. WHEN holiday data covers the target month, the system SHALL offer every
  holiday and observed-holiday date in that month in the holiday poll,
  regardless of weekday.
- R2. WHEN holiday data covers the target month, the system SHALL omit every
  such date from the Friday, Saturday and Sunday polls. R1 and R2 supersede
  001 R7 and the de-duplication clause of 001 R42.
- R3. The system SHALL post the no-holidays message only WHEN holiday data
  covers the target month and that month contains zero holiday dates.
- R4. WHEN holiday data does not cover the target year, the system SHALL keep
  every Friday, Saturday and Sunday in its weekday poll, omit both the holiday
  poll and the no-holidays message, and exit non-zero (002 R12 unchanged).
- R5. WHEN a run is narrowed with `--only`, each selected poll SHALL have the
  same options it would have in an un-narrowed run for that month.
- R6. README.md, docs/USAGE.md and AGENTS.md SHALL describe holiday precedence
  and SHALL NOT state that weekend or Friday holidays are left out of the
  holiday poll.

## Open questions

None.

## Decisions

- 2026-12-29 A Friday holiday belongs in the holiday poll (owner).
- 2026-12-29 The same applies to Saturdays and Sundays (owner: the date is
  omitted "from every other poll").
- 2026-12-29 Ship separately and first (proposed to the owner, no objection;
  rationale: the 25 January run would otherwise put CNY, 6-7 Feb, in the
  weekend polls).
- 2026-12-29 Holiday timings stay `AM`/`PM` here; 005 makes them configurable.

## Acceptance criteria

- [x] AC1 (R1, R2, R3): Given January 2027, when polls are built, then the
  holiday options are `1 Jan, AM`, `1 Jan, PM`, `cmi`; the Friday poll starts at
  `8 Jan`; and there is no no-holidays message.
- [x] AC2 (R1, R2): Given February 2027, then the holiday poll offers 6, 7 and
  8 Feb, the Saturday poll omits 6 Feb, and the Sunday poll omits 7 Feb.
- [x] AC3 (R1): Given January 2023 (five holidays, the most in any month of the
  committed snapshot), then the holiday poll builds with exactly 11 options.
- [x] AC4 (R3): Given September 2026, then the no-holidays message is built and
  no holiday poll is.
- [x] AC5 (R4): Given an uncovered year, then weekday polls contain every
  matching date, no holiday item exists, and the exit code is 1.
- [x] AC6 (R5): Given January 2027 with `--only fridays`, then the Friday poll
  still omits 1 Jan.
- [x] AC7 (R6): Given the three documents, when reviewed, then each matches
  R1-R3 (verified by review).
