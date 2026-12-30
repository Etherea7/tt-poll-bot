---
id: 005-group-settings-dashboard
title: Per-group poll settings and dashboard
status: ready
created: 2026-12-29
updated: 2026-12-29
parent: 001-monthly-telegram-polls
children: []
related: [002-deployment-safety, 004-holiday-precedence]
---

# Per-group poll settings and dashboard

## Problem

Every Telegram group receives the same four polls on the same day, and the days,
timings and venues are fixed in source code. The owner wants to see what each
group receives and change it from a web page: which days are polled, the session
timings for each day, the day of the month the polls go out, whether polls are
grouped by weekday or by week, and whether holidays get their own poll.

## Goals

- Each group has its own send day, poll style, days, timings, venues and
  holiday setting.
- The owner can view and change those settings, and preview the result, from a
  web page.
- Settings that cannot fit a Telegram poll are caught before they are saved, and
  again before anything is sent.
- `main` keeps receiving what it receives today until the owner changes it.
- The owner can send one group's polls for a chosen month on demand.
- Nothing is sent twice unless the owner explicitly confirms a repeat.

## Non-goals

- Choosing the hour at which polls are posted. GitHub starts scheduled jobs
  hours late (observed 10:31-17:51 for a 09:17 schedule), so only the day is set.
- Posting one poll per week through the month. All of a month's polls go out
  together.
- Leaving out a single date or a single week.
- Editors other than the owner; a hosted backend, database or login system.
- Managing chat IDs or the bot token from the dashboard.
- Sending to several groups at once from the dashboard.
- Free-form editing of question wording beyond venue and timings.

## Terms

- **Slot**: a session timing shown to members, e.g. `7-10pm` or `AM`.
- **Monthly style**: one poll per selected weekday, listing that weekday's dates.
- **Weekly style**: one poll per week, listing that week's selected days.
- **Week**: Monday to Sunday, cut off at the edges of the target month.
- **Settled**: a group with any delivery entry for the target month.

## Requirements

### Settings

- R1. Settings SHALL live in one committed JSON file keyed by group alias, and
  SHALL contain no chat ID or token.
- R2. Each group SHALL have: a send day (integer 1-28); a style (`monthly` or
  `weekly`); for each selected weekday, one or more slots and an optional venue;
  and a holiday setting (on/off, with one or more slots and an optional venue).
- R3. Each selected weekday in a monthly-style group SHALL also carry a flag for
  whether members may add options. Weekly and holiday polls SHALL NOT allow it.
- R4. The initial settings for `main` and `test` SHALL be send day 25, monthly
  style, holidays on, with the days, slots, venues and add-option behaviour in
  use at the time of implementation.

### Building polls

- R5. Monthly style SHALL produce one poll per selected weekday, with the
  question `<Weekday> TT Sessions`, then ` @ <venue>` if a venue is set.
- R6. WHEN a monthly or holiday poll has exactly one slot, the slot SHALL be
  appended to the question as `, <slot>` and options SHALL be bare dates
  (`5 Mar`). WHEN it has several, options SHALL be `<date>, <slot>`.
- R7. Weekly style SHALL produce one poll per week that has at least one
  remaining date, with the question `TT Sessions, 5-7 Mar` naming the
  first and last dates offered (or `TT Sessions, 5 Mar` for a single date), and options of the
  form `Fri 5 Mar, 7-10pm`. Weekly polls SHALL NOT show a venue.
- R8. WHEN a group's holiday setting is on and holiday data covers the month,
  every holiday date SHALL appear only in that group's holiday poll, titled
  `Public Holiday TT Sessions`, then ` @ <venue>` if a venue is set, and in none
  of its other polls. This applies to holidays on any weekday, selected or not.
- R9. WHEN the holiday setting is on, data covers the month, and the month has no
  holidays, the group SHALL receive the no-holidays message.
- R10. WHEN the holiday setting is off, the group SHALL receive no holiday poll
  and no no-holidays message, and holidays SHALL stay in its other polls as
  ordinary dates.
- R11. WHEN a due group's holiday setting is on but holiday data does not cover
  the target year, the group SHALL still receive its other polls with every date
  kept, and the run SHALL exit non-zero.
- R12. A poll left with no dates SHALL NOT be sent. Every poll sent SHALL end
  with `cmi`, be non-anonymous, and be multi-select.

### Limits

- R13. Settings SHALL be rejected WHEN a monthly weekday has more than 2 slots
  (5 dates x 3 slots + `cmi` = 16), a weekly group has more than 11 slots across
  its selected days, or a holiday setting has more than 2 slots.
- R14. Settings SHALL be rejected WHEN any question they can produce exceeds 300
  characters or any option exceeds 100; WHEN a slot is empty or repeated within a
  day; or WHEN a group has neither a selected weekday nor holidays on.
- R15. Every rejection SHALL name the group, the day or poll, the actual count
  and the maximum.
- R16. The job SHALL apply the same checks to the settings file, and SHALL check
  each built poll against the 12-option maximum, before writing any claim.

### Scheduling and delivery

- R17. The workflow SHALL run daily. A scheduled run SHALL process a group only
  WHEN the Singapore day of month is on or after its send day and the group is
  not settled for the target month, which remains the following month.
- R18. WHEN no group is due, a scheduled run SHALL exit 0 without requesting
  holiday data, writing state, or contacting Telegram.
- R19. A scheduled run SHALL NOT send a settled group anything further for that
  month, including after its style, days or send day change. WHEN a settled group
  still has a `claimed` entry, the run SHALL exit non-zero and name it.
- R20. The delivery record SHALL support a key for each weekday, each week of the
  month and the holiday item. Existing records SHALL stay valid without edits.
- R21. All polls for a group SHALL be built, claimed and pushed before its first
  Telegram request. The polls sent SHALL be those built at claim time, even if
  the settings file changes in between.
- R22. WHEN one group cannot be built, has an outstanding claim, or has settings
  but no configured chat ID, other due groups SHALL still be processed and the
  run SHALL exit non-zero. An invalid settings file SHALL stop the whole run
  before any claim.
- R23. A group with a configured chat ID but no settings SHALL be sent nothing,
  and the run SHALL log its alias.
- R24. Manual dispatch SHALL keep its month, group, poll, preview and force
  inputs, SHALL ignore send days, and SHALL still default to preview. The
  `--slots` flag SHALL be removed, since slots come from settings.

### Dashboard

- R25. The dashboard SHALL be a static GitHub Pages site showing, for each group,
  its settings, its next send date, and for the upcoming target month which polls
  are delivered, claimed or not yet sent.
- R26. The dashboard SHALL let the owner add and remove groups and edit every
  setting in R2 and R3. For a new group it SHALL say that the chat ID must also
  be added to the repository variable.
- R27. The dashboard SHALL preview the exact questions and options the current,
  possibly unsaved, settings produce for a chosen month, using the committed
  holiday snapshot.
- R28. WHILE settings fail R13 or R14, saving SHALL be disabled and the R15
  message shown.
- R29. The dashboard and the job SHALL use the same source modules for poll
  building and validation, with no build step and no runtime dependency.
- R30. Saving SHALL first show the changes and require confirmation, then commit
  only the settings file to `main`. WHEN the file changed since it was loaded,
  the save SHALL be refused without overwriting it, and the unsaved edits kept.
- R31. WHEN an edited group is already settled for the upcoming month, or its
  send day has already passed and it is not settled, the dashboard SHALL say
  before saving that the change applies from the following month, or that polls
  will go out on the next daily run, respectively.

### Manual send

- R36. The dashboard SHALL offer a send control that takes exactly one group and
  one month and dispatches the existing workflow live for that pair, whatever
  the group's send day. It SHALL offer no all-groups choice.
- R37. The selectable months SHALL run from the current Singapore month to the
  last month the committed holiday snapshot covers. The job SHALL also refuse to
  prepare or send a month before the current Singapore month.
- R38. WHEN the send control is used, the dashboard SHALL re-read the delivery
  record. IF the pair is settled, it SHALL show a prompt saying the polls were
  already sent (or, for a `claimed` entry, may have been sent) and that
  continuing posts them again, with Yes and Cancel. Only Yes SHALL dispatch, with
  force set; Cancel SHALL dispatch nothing.
- R39. WHEN the pair is not settled, the dispatch SHALL NOT set force. An
  un-forced manual run that is not narrowed to named polls SHALL send a settled
  group nothing, even if its style has changed, so a stale page cannot duplicate.
- R40. The send control SHALL be disabled WHILE that group has unsaved edits,
  no token is stored, or a dispatch is in flight, and SHALL state the reason.
- R41. After a dispatch the dashboard SHALL report whether GitHub accepted it and
  link to the workflow's runs. It SHALL NOT claim the polls were delivered until
  the delivery record says so.
- R42. WHEN the target month is the current month, dates before today in
  Singapore SHALL be left out of every poll. IF no date remains, nothing SHALL be
  sent. The no-holidays message SHALL still depend on the whole month (R9).

### Security

- R32. Viewing SHALL need no token. Saving SHALL use a GitHub token entered by
  the owner, kept only in that browser, sent only to `api.github.com`, never
  placed in a URL or log, and removable with a visible control.
- R33. The setup guide SHALL specify a fine-grained token limited to this
  repository with only Contents and Actions read/write and an expiry, and SHALL
  warn that it can post to the groups and change the code that runs with the bot
  token.
- R34. The page SHALL load no third-party resource, SHALL enforce this with a
  Content Security Policy, and SHALL render settings values as text, never HTML.

### Documentation

- R35. README.md, docs/USAGE.md and AGENTS.md SHALL cover the settings file, both
  styles, option limits, daily scheduling, dashboard setup and adding a group.

## Open questions

None.

## Decisions

- 2026-12-29 Q1 -> All of a month's weekly polls post together, on a send day set
  per group; `main` stays monthly and another group uses weekly (owner).
- 2026-12-29 Q2 -> Selected days are the same every week; no one-offs (owner).
- 2026-12-29 Q3 -> The owner is the only editor (owner). This selects the static
  page with a GitHub token over a hosted backend, as put to the owner together
  with the token's risk and the settings being publicly viewable.
- 2026-12-29 Q4 -> "Hour" means the session timing for each day in the poll, not
  the posting time (owner). Posting is therefore set by day only.
- 2026-12-29 Holiday polls are a per-group switch; when on, the date leaves every
  other poll for that group (owner).
- 2026-12-29 Settled groups are never topped up automatically (derived from
  constitution principle 2: a duplicate is worse than a miss).
- 2026-12-29 A confirmed Save (R30) is the owner's explicit confirmation of that
  exact `main` update, so the protected-branch rule is unchanged.
- 2026-12-29 Shared modules are type-checked `.js` with JSDoc, because browsers
  cannot run `.ts` and the project has no build step (R29).

Low-stakes defaults, each reversible with a small edit and no migration:

- 2026-12-29 Weeks run Monday to Sunday and are cut at the month's edges, so no
  date is polled in two months (provisional - default adopted, revisit on
  review; presentation).
- 2026-12-29 Question and option wording in R5-R7 (provisional - default adopted,
  revisit on review; wording). It reproduces today's text for `main`.
- 2026-12-30 Weekly polls show day and time only, no venue, for now (owner).
- 2026-12-29 New groups start with send day 24, about a week before the new month
  (provisional - default adopted, revisit on review; editable default).
- 2026-12-29 The no-holidays message is kept while holidays are on (provisional -
  default adopted, revisit on review; message behaviour).
- 2026-12-29 Weekly polls do not let members add options (provisional - default
  adopted, revisit on review; isolated flag).

- 2026-12-29 Add an on-demand send for one selected group and month, limited to
  the current month onward, with a Yes/Cancel prompt when already sent (owner).
  This replaces the earlier non-goal and adds Actions write to the token.
- 2026-12-29 A current-month send leaves out dates already past (provisional -
  default adopted, revisit on review; isolated filter, scheduled runs unaffected).

- 2026-12-30 The same token also covers `tt-poll-votes`: a fine-grained token has one set
  of permissions for all its repositories, and one token is simpler than two (R33).

## Acceptance criteria

- [x] AC1 (R1, R2): Given the committed settings file, then it validates and
  contains no chat ID or token pattern.
- [x] AC2 (R3-R6, R12): Given the initial settings, when `main` is built for
  March 2027, then every payload deep-equals the output of the implementation
  this work started from.
- [x] AC3 (R7, R8): Given a weekly Fri/Sat/Sun group with holidays on, when March
  2027 is built, then there are four weekly polls and one holiday poll, the
  holiday poll offers 10 and 26 Mar, and the last weekly poll offers only 27 and
  28 Mar.
- [x] AC4 (R7): Given a weekly Fri/Sat/Sun group with holidays off, when January
  2027 is built, then there are five polls and the first offers 1, 2 and 3 Jan.
- [x] AC5 (R9, R10): Given a covered month with no holidays, then a holidays-on
  group gets the message and a holidays-off group gets no holiday item.
- [x] AC6 (R10): Given holidays off, when March 2027 is built, then 26 Mar is in
  the ordinary poll.
- [x] AC7 (R11): Given an uncovered year, then a due holidays-on group receives
  its other polls with every date and the exit code is 1.
- [x] AC8 (R12): Given a weekly group whose only selected day in one week is a
  holiday and holidays are on, then no poll is built for that week.
- [x] AC9 (R13, R15): Given 3 slots on a monthly weekday, 12 slots across a
  weekly group, or 3 holiday slots, then validation fails naming the group, the
  day or poll, the count and the maximum; 2, 11 and 2 pass.
- [x] AC10 (R14): Given an over-long venue, an empty slot, a repeated slot, or a
  group with nothing selected, then validation fails.
- [x] AC11 (R16): Given invalid settings or a month with six holidays and two
  holiday slots, when prepare runs, then no claim is written for that group.
- [x] AC12 (R17, R18): Given send day 24, then the group is not processed on the
  23rd, is processed on the 24th, and is processed on the 26th if unsettled; and
  given no due group, no fetch or state write occurs.
- [x] AC13 (R19): Given a group delivered in monthly style, when it is switched to
  weekly before month end, then the next scheduled run sends it nothing; given an
  outstanding claim, the run exits 1 naming it.
- [x] AC14 (R20): Given the current `state/delivered.json`, then it parses
  unchanged, and new weekday and week keys parse.
- [x] AC15 (R21): Given settings edited between prepare and live, then the polls
  sent are those built at prepare.
- [x] AC16 (R22, R23): Given one failing and one healthy due group, then the
  healthy group is delivered and the exit code is 1; a group without settings is
  logged and sent nothing.
- [x] AC17 (R24): Given a manual dispatch before a group's send day, then it
  previews by default; and `--slots` is rejected as an unknown flag.
- [x] AC18 (R25-R27): Given the dashboard without a token, then groups, next send
  date, delivery status and a preview are shown, and the preview equals the CLI
  preview for the same settings, month and holiday data.
- [x] AC19 (R28): Given a third slot on a monthly weekday, then Save is disabled
  and the reason shown; removing it enables Save.
- [x] AC20 (R29): Given the page and the job, then both import the same modules,
  and `dependencies` in package.json is empty.
- [x] AC21 (R30): Given a confirmed save, then exactly one commit changing only
  the settings file is requested; given a stale version, nothing is overwritten
  and the edits remain on screen.
- [x] AC22 (R31): Given a settled group, or an unsettled group past its send day,
  then the matching notice appears before saving.
- [x] AC23 (R32, R34): Given a mocked save, then the token appears only in the
  request header to `api.github.com`, is gone after removal, the policy blocks
  other origins, and a venue containing HTML is shown as text.
- [x] AC24 (R33, R35): Given the documentation, when reviewed, then it covers
  every listed topic (verified by review).
- [x] AC25 (R36, R39): Given an unsettled group and month, when send is used, then
  one dispatch is requested with that group, that month, preview off, force off.
- [x] AC26 (R37): Given today is 2027-03-15 in Singapore, then March 2027 is
  selectable and February is not, and the job refuses to prepare February.
- [x] AC27 (R38): Given a settled pair, then the prompt appears; Cancel requests
  nothing and Yes requests one dispatch with force on. Given the pair became
  settled after the page loaded, the prompt still appears.
- [x] AC28 (R39): Given a group delivered in monthly style and now weekly, when an
  un-forced, un-narrowed manual run executes, then it sends nothing.
- [x] AC29 (R40, R41): Given unsaved edits or no token, then send is disabled with
  a reason; given a rejected dispatch, the error is shown and nothing is reported
  as sent.
- [x] AC30 (R42): Given today is 2027-03-15, when March 2027 is built, then no
  option predates 15 Mar and the preview matches; given no remaining dates,
  nothing is sent.
