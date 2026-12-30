---
id: 006-attendance-calendar
title: Attendance calendar in the dashboard
status: ready
created: 2026-12-29
updated: 2026-12-29
parent: 005-group-settings-dashboard
children: []
related: [001-monthly-telegram-polls, 002-deployment-safety]
---

# Attendance calendar in the dashboard

## Problem

To see who is free for a session, the owner has to open every poll in Telegram
and tap through its options. The owner wants a calendar in the dashboard showing
how many people are available each day and, for a chosen day, who is available
for each timing.

This replaces the unmerged `feature/004-attendance-roster` work, whose pinned
Telegram message is no longer wanted. Its vote-collection code is reused.

## Goals

- The owner sees, per group and month, how many different people are available on
  each session day, and who is available for each timing on a chosen day.
- Voter names and votes are never published in the public repository, its logs,
  or the public dashboard page.
- Vote collection can never affect whether or how polls are sent.

## Non-goals

- Any message, pin or edit in Telegram showing attendance.
- Votes cast in polls sent before this feature is live.
- Listing members who have not voted. The bot cannot list a group's members.
- Access for anyone but the owner. Changing votes from the dashboard.
- Freshness better than about an hour.

## Terms

- **Private store**: a separate private GitHub repository holding only votes.
- **Registration**: the record of what a sent poll's ID and options mean. It
  holds no personal data.
- **Available**: a member who currently has a session option selected.

## Requirements

### Registering polls

- R1. WHEN Telegram accepts a poll, the poll job SHALL record in the public state
  its poll ID, group alias, month, kind, and for each option its persistent ID
  and session (date and slot), or that it is `cmi`.
- R2. WHEN registration fails or Telegram's reply lacks an ID, the poll SHALL NOT
  be resent, its delivery status SHALL be unaffected, and the run log SHALL say
  so.
- R3. WHEN a poll is sent again for the same group, month and kind, the newest
  registration SHALL replace the earlier one.

### Collecting votes

- R4. A separate workflow SHALL run hourly and on demand, as the only consumer of
  `getUpdates`, requesting only `poll` and `poll_answer` updates.
- R5. A `poll_answer` SHALL replace that member's whole previous selection for
  that poll. An empty selection SHALL remove the member from that poll.
- R6. Votes SHALL be keyed by persistent option ID. A non-empty answer without
  persistent IDs SHALL fail the run rather than be matched by position.
- R7. Votes for a poll with no registration yet SHALL be stored and SHALL appear
  once it is registered.
- R8. The update offset SHALL be stored with the votes in one file, and a run
  SHALL acknowledge only updates that an earlier run already pushed, so a failed
  push loses no votes.
- R9. A failed collection run SHALL exit non-zero.
- R10. Votes and names SHALL be deleted from the current file 60 days after their
  month ends, and an unregistered poll's 60 days after its last vote. Names no
  longer referenced by a vote SHALL be deleted with them.

### Privacy

- R11. Names, Telegram user IDs, votes and member-added option text SHALL be
  written only to the private store.
- R12. Before writing, the collection workflow SHALL confirm the store repository
  is not publicly readable, and SHALL fail without contacting Telegram if it is.
- R13. The collection job's output SHALL contain only counts and poll IDs.
- R14. Write access to the store SHALL use a deploy key limited to that one
  repository, held as an Actions secret.
- R15. The dashboard SHALL read votes only with the owner's token and SHALL NOT
  save them in browser storage.

### Calendar

- R16. For a chosen group and month the dashboard SHALL show a Monday-first month
  calendar. Each day with a registered session SHALL show the number of different
  members available for at least one of its timings, including zero.
- R17. Choosing a day SHALL list every timing that day with its count and the
  names available for it.
- R18. Members who chose `cmi` SHALL NOT count towards any day through that
  choice, and SHALL be listed separately for the month.
- R19. Options added by members SHALL be listed separately with their voters and
  SHALL NOT be counted towards a day.
- R20. Names SHALL show the first name, plus the last-name initial where two
  members of the same group would otherwise look alike.
- R21. The calendar SHALL show when votes were last collected, and SHALL warn
  WHEN that is more than 24 hours ago.
- R22. WHEN there is no token, no access to the store, or no registered poll for
  the month, the calendar SHALL say which, and SHALL NOT show zeros.
- R23. Days SHALL be reachable and openable by keyboard, and counts SHALL NOT be
  conveyed by colour alone.

### Documentation

- R24. docs/USAGE.md SHALL cover creating the store, the deploy key, the extra
  token access, and what happens after an outage of more than 24 hours.

## Open questions

None.

## Decisions

- 2026-12-29 No pinned roster message; show attendance in the dashboard (owner).
- 2026-12-29 A day shows unique people; opening it shows each timing (owner).
- 2026-12-29 Votes live in a separate private repository (owner chose option A
  over making this repository private or publishing only counts). Supersedes the
  2026-08-13 decision to make this repository private.
- 2026-12-29 Votes for unregistered polls are kept, not dropped as in the earlier
  branch, because a vote can arrive before its registration is pushed (derived
  from the no-lost-votes goal).
- 2026-12-29 Retention stays 60 days (owner decision of 2026-08-13 carried over).
  Git history in the private store keeps older data.
- 2026-12-29 `cmi` and member-added options are listed separately, as proposed to
  the owner (provisional - default adopted, revisit on review; presentation).

- 2026-12-30 One scheduled run reads up to 20 pages, pushing each before requesting
  the next. R8's guarantee (only pushed updates are acknowledged) holds per page, and
  a busy send day cannot outgrow GitHub's irregular hourly schedule.
- 2026-12-30 After 48 hours without updates the stored offset is not used: Telegram
  restarts update IDs at a random number after a quiet week.
- 2026-12-30 A sent poll that cannot be registered also turns the run red, so the
  owner hears about it (R2).

## Acceptance criteria

- [ ] AC1 (R1, R3): Given an accepted poll, then its registration maps every
  option to a session or `cmi`; a resend leaves only the newer one.
- [ ] AC2 (R2): Given a reply without IDs or a failing write, then the poll is
  delivered once, stays `delivered`, and the log reports it.
- [ ] AC3 (R4): Given the workflow, then it is hourly, never overlaps itself, and
  requests exactly the two update types; no code calls `setWebhook`.
- [ ] AC4 (R5, R6): Given a member who chose A and B then only B, then only B is
  stored; an empty answer removes them; an answer without persistent IDs fails.
- [ ] AC5 (R7): Given a vote stored before its poll is registered, when it is
  registered, then the vote appears on the right day.
- [ ] AC6 (R8, R9): Given a run whose push fails, when the next run starts, then
  it requests the same offset; a failed run exits non-zero.
- [ ] AC7 (R10): Given a month that ended 61 days ago, then its votes and its
  otherwise unreferenced names are gone; at 60 days they remain.
- [ ] AC8 (R11, R13): Given a collection run with named voters, then its output
  and the public state contain no name, user ID or member-added text.
- [ ] AC9 (R12, R14): Given a publicly readable store, then the workflow stops
  before collecting; and the only write credential is the deploy key.
- [ ] AC10 (R16-R18): Given one member on both Saturday timings and another on
  one, then the day shows 2, the timings show 2 and 1, and a `cmi`-only member is
  listed separately.
- [ ] AC11 (R19, R20): Given a member-added option and two members sharing a first
  name, then the option is listed separately and both show an initial.
- [ ] AC12 (R15, R21-R23): Given no token, no access, no polls, or stale votes,
  then the matching message shows; votes are absent from browser storage; and a
  day opens with the keyboard.
- [ ] AC13 (R24): Given docs/USAGE.md, then every listed topic is covered
  (verified by review).
