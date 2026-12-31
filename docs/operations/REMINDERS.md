# Reminders: one personal message a day

Built 2026-12-31 (migrations 285 to 287). It replaces the picker inside the First
collab engine (224) and grows it from creators to brands as well. It builds on the
owner's notification plans of 25 and 27 December 2026 (kept out of this public repo).

**Console:** Reminders (`/dashboard/admin/reminders`).

## How a message is chosen

Every 10 minutes the database timer calls `/api/cron/engage`. For each person whose hour
has come, `notify_people()` lists what is really waiting for them, and `pickNudge()` in
`packages/core/src/nudge-pick.ts` chooses one or says why not:

1. One a day. A broadcast, a live notice (a request, a message) or a reminder already
   sent today means nothing more today.
2. From 9 AM to 9 PM in India, from the hour that person usually opens Influnet.
3. Someone waiting comes first, then steps that open Influnet up, new work, and habit last.
4. Three in a row that brought nothing back: every second day. Seven: once a week.
5. Each message has its own gap and its own limit, and stops when the thing is done.
6. Reminders turned off by the person, and suspended accounts, are always respected.

The console's "Who gets what", the timer and the tests all call the same function.

## Email, WhatsApp, and people no push can reach

- **Email** is used only when no push can reach the person, only for messages marked
  "Email too", at most one every 3 days each and 30 a day in all. Every normal email rule
  (opt-outs, bounces, daily and monthly limits) still applies. It has its own switch.
- **WhatsApp** has a place in the code (`NudgeChannel`) and no sender. The company number
  does not exist yet.
- Everyone else gets nothing and is listed under "Can't be reached".

## The switches

| Switch | Who | Does |
|---|---|---|
| Stop everything | anyone who manages the section | Nothing goes out from the next run |
| Reminders go to | super admin | Off, test accounts only, everyone |
| Email when no phone | super admin | The same three |
| Get nothing, of every 100 | super admin | Held back, to compare. 0 until it is set; 10 is a good start |
| Each message | section managers; "everyone" super admin only | Off, test accounts only, everyone |

A message reaches real people only when **both** the main switch and its own are on
everyone. The 11 new messages ship off. The 20 that already existed keep "everyone",
which means nothing until the main switch does too.

`BROADCAST_DRY_RUN=true` on a server records messages and sends none.

## What the figures mean

- **Arrived:** Google, Apple or the mail service took it (asked 15 minutes later).
- **Tapped:** they opened the app from it. **A push that was read and not tapped cannot be
  seen by anyone.** That is why "came back" is shown beside it.
- **Came back:** used Influnet within 2 hours.
- **Did it:** did the thing the message was about within 3 days.
- **Do reminders help?** compares people who got reminders with the held-back group, each
  person counted once. It says "too early" under 30 people on either side, and calls a
  difference only when chance would rarely give it.
- Test accounts are left out unless ticked. Days are Indian days. Sends by hand and Influnet
  collab news are counted apart.

## Turning it on

1. Mark your own account as a test account under Users.
2. On Reminders, open a message and press "Send version 1". Do it for a few.
3. Look at "Who gets what" with "As if everything was on".
4. Turn on the messages you want, for test accounts, and wait a day.
5. Set 10 in "Get nothing, of every 100", then set the main switch to everyone.

## Changing it

- A new message: a row in `NUDGE_MESSAGES` (`packages/core/src/nudges.ts`), its rows in
  `notify_people()`, and its goal in `nudge_goal_met()`. A test checks its words, its
  length, and that a tap opens a screen the app has. It is off until switched on.
- Say only what the database knows. No invented counts, no "brands are looking for you".
- **What Influnet is, in every line** (the owner, 2026-12-31): a brand that wants to work
  with a creator gets their Influnet link, opens it, signs up and sends the request, and the
  project is run here. Influnet does not hand out projects, so nothing may hint that work is
  waiting unless a real request or campaign is there.
- The collab reward comes from `first_collab_settings.reward_months`. Never write a period.
- Tables: `nudge_settings`, `nudge_kinds` (switch and words per message), `nudge_log`
  (one row per message sent), `nudge_held` (what the held-back group would have got),
  `nudge_seen` (who was already looked at today).
- The Influnet collab itself is still run from First collab & nudges.
