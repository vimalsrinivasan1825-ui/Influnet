# Reminders: one personal message a day, two at most

Built 2026-12-31 (migrations 285 to 287; personal hours and the second message, 292 and 293). It replaces the picker inside the First
collab engine (224) and grows it from creators to brands as well. It builds on the
owner's notification plans of 25 and 27 December 2026 (kept out of this public repo).

**Console:** Reminders (`/dashboard/admin/reminders`).

## How a message is chosen

Every 10 minutes the database timer calls `/api/cron/engage`. For each person whose hour
has come, `notify_people()` lists what is really waiting for them, and `pickNudge()` in
`packages/core/src/nudge-pick.ts` chooses one or says why not:

1. **Their own morning.** The first one goes out in the hour that person usually *first*
   opens Influnet (the middle one of the last 30 days, from 3 days of use on). Unknown: 9 AM.
   Never before 6 AM or from 9 PM in India. Nobody hears within 3 hours of using Influnet,
   or 1 hour when somebody is waiting for them. On a day they came by themselves, the small
   things wait for the evening.
2. **A second, different one** in their evening (7 PM when unknown), at least 5 hours later,
   also when they have been here that day (since 2027-01-01). Whoever was here is never asked
   to come back. "In a day, at most" on the console turns the second one off. A broadcast
   since 6 AM or a live notice today means no reminder at all; a broadcast in the night does
   not count.
3. Someone waiting comes first, then steps that open Influnet up, new work, and habit last.
   Among the last ones, the kind this person has answered before goes ahead.
4. **Silence changes the plan** (`nudgePace()`), counted in days we reminded them since they
   were last here: under 5, up to two a day; 5 to 9, one, in the evening instead; 10 to 14,
   every 3 days, and we say once that we send fewer; 15 on, weekly. After 60 days away
   nothing. Opening Influnet once starts it from the top.
5. Each message has its own gap and its own limit, and stops when the thing is done.
6. Reminders turned off by the person, and suspended accounts, are always respected.

Two messages go to everyone the switches cover, whatever the share is: a brand is waiting for
an answer, and a business has not sent its first request (every second day, 10 times at most).

The console's "Who gets what", the timer and the tests all call the same function.

## Inzu

Every reminder carries a picture of him (`pose` in `NUDGE_MESSAGES`, files in
`apps/web/public/inzu`, drawn by `node scripts/build-inzu-push.mjs`), and he says some of the
lines himself. Android shows the picture. An iPhone shows the text only: pictures there need
a new store version with a notification extension. His switch under App cards & signup also
takes the pictures and every line with his name out of reminders.

## Several accounts on one phone

Since migration 302 a phone gets the notifications of every account signed in on it, with the
account's name in front ("Vimal: New message from Kamalesh"), and a tap opens that account.
An account joins the first time it is opened in an app that knows this; signing out stops it
for that account only. An older app still has one account per phone. A broadcast reaches such
a phone once.

## Email, WhatsApp, and people no push can reach

- **Email** is used only when no push can reach the person, only for messages marked
  "Email too", at most one every 3 days each and 30 a day in all. Every normal email rule
  (opt-outs, bounces, daily and monthly limits) still applies. It has its own switch.
- **WhatsApp** has a place in the code (`NudgeChannel`) and no sender. The company number
  does not exist yet.
- Everyone else gets nothing and is listed under "Can't be reached".

## Getting a yes to notifications

It can never be required, and never rewarded: App Store guidelines 4.5.4 and 3.2.2.

- **Signing up:** the step shows an example, then the phone's own question. "Not now" says
  once what they could miss; the second one goes on.
- **After that:** a card at each opening until notifications are on, and once Instagram is verified.
- **Every answer is kept** (`push_answers`, 294). See "Can't be reached" on the console. Somebody
  who leaves before finishing sign-up has no account, so they are not in it.
- **Quiet iPhones:** after "Not now", an iPhone can take our notifications without a sound or
  a banner. Off until `feature_flags.quiet_push` is true. Before turning it on for real people, check on
  a real iPhone that "Turn on notifications" still brings up the phone's own question afterwards.

## The switches

| Switch | Who | Does |
|---|---|---|
| Stop everything | anyone who manages the section | Nothing goes out from the next run |
| Reminders go to | super admin | Off, test accounts only, everyone |
| In a day, at most | super admin | One or two |
| Email when no phone | super admin | The same three |
| Real people who get them, of every 100 | super admin | 100 is everyone. A smaller number starts with that share; raising it only adds people. The rest are written down, not sent, and compared |
| Chosen people | super admin | Picked under **Who gets what**. They always get reminders, whatever the share is; with a share of 0, only they do |
| Get nothing, of every 100 | super admin | Held back, to compare. 0 until it is set; 10 is a good start |
| Each message | section managers; "everyone" super admin only | Off, test accounts only, everyone |

A message reaches real people only when **both** the main switch and its own are on
everyone. The 11 messages new in 285 ship off, and the 5 new in 292 ship for test accounts. The 20 that already existed keep "everyone",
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
5. Set 5 in "Real people who get them, of every 100", look at **Who gets what**, then set the main switch to everyone. Raise the share when the results look right.
   Going back to a server from before migration 297 ignores the share: set the main switch to test accounts first.
6. At 100, set 10 in "Get nothing, of every 100" to keep a group to compare with.

## Changing it

- A new message: a row in `NUDGE_MESSAGES` (`packages/core/src/nudges.ts`), its rows in
  `notify_people()`, and its goal in `nudge_goal_met()`. Four are worked out in `pickNudge()`
  instead, because they depend on the moment: `turn`, `morning`, `streak_tonight`, `quieter`. A test checks its words, its
  length, and that a tap opens a screen the app has. It is off until switched on.
- Say only what the database knows. No invented counts, no "brands are looking for you".
- **What Influnet is, in every line** (the owner, 2026-12-31): a brand that wants to work
  with a creator gets their Influnet link, opens it, signs up and sends the request, and the
  project is run here: agree, get paid properly, and end with a stronger page for the next
  brand. Influnet does not hand out projects, so nothing may hint that work is
  waiting unless a real request or campaign is there.
- The collab reward comes from `first_collab_settings.reward_months`. Never write a period.
- Tables: `nudge_settings`, `nudge_kinds` (switch and words per message), `nudge_log`
  (one row per message sent), `nudge_held` (what the held-back group would have got),
  `nudge_seen` (who was already looked at today).
- The Influnet collab itself is still run from First collab & nudges.
