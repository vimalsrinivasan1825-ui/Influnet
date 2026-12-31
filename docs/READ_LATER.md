# Read later

Things the owner asked to keep and read when there is time.

**For agents:** when the owner asks "is there anything I need to look into?" (or read, check, decide), show the open rows below in plain words, with a link to each file. When they say they have read one, move it to Done with the date. When they say "keep this for later", add a row here.

## To read

| Added | What | Why it matters | Where |
|---|---|---|---|
| 2026-12-30 | What you can change from the admin page | Shows what works today without an app update, 12 things we could add, and what always needs an update. Suggested start: Home cards, top banner, search questions | [ADMIN_CONTROL_LIST.md](operations/ADMIN_CONTROL_LIST.md) |
| 2026-12-30 | How to send broadcasts to creators | The four posters, the three pictures, how to send and reuse one, and what is left before real creators get it | [BROADCAST_GUIDE.md](operations/BROADCAST_GUIDE.md) |
| 2026-12-30 | Alerts, automatic recovery and the Influnet MCP server (plan only, nothing built) | The 28 December outage lasted 11 hours because the app noticed in under a minute but had no way to tell anyone. The plan: Slack and email alerts, a check every minute, a second Instagram provider, signup tracking in the app, a read-only MCP server, and Claude looking into serious alerts | [ALERTING_AND_MCP_PLAN_2026-12-29.md](operations/ALERTING_AND_MCP_PLAN_2026-12-29.md) |

## To decide

| Added | What | What is needed |
|---|---|---|
| 2026-12-30 | **When you can:** move Supabase and GitHub to the other account | Say which account. It can be done without breaking the app if you follow the [checklist](operations/ACCOUNT_MOVE_CHECKLIST.md) |
| 2026-12-30 | Which admin controls to build first | Pick from list 2 in the file above |
| 2026-12-30 | Paying for Pro inside the store apps | You said later. Google Play first (most of it is built), then Apple |
| 2026-12-30 | Move broadcasts to the live app | First check READY? on your own phone, then send to test accounts |
| 2026-12-30 | Two separate pictures in Android notifications | Needs a new app version. Check how the closed notification looks first |
| 2026-12-30 | **Soon:** move Apify to a paid plan | Only you can do this. At the 28 December rate a free account lasts about 3 days, so Instagram checks could stop again |
| 2026-12-30 | **Soon:** 8 Razorpay payment notifications rejected on live, 27 and 28 December | Cause not known yet. Pro subscriptions depend on these. Say yes to have it looked into |
| 2026-12-30 | Start building the alerts (step 1 of the plan) | A yes, plus a Slack workspace with two channels: critical and warnings |
| 2026-12-30 | Daily jobs that do nothing but report success | A missing setting means verify-Instagram reminders, Pro renewal reminders and your daily summary do not go out. Say yes to have it fixed |
| 2026-12-30 | Release app updates in steps | Today every release to live reaches 100% of phones at once. Suggested: one update a week, starting at 20 to 25%, with Increase and Revert buttons. This replaces the automatic release you asked for on 1 October |
| 2026-12-31 | **Soon:** move the live database to Supabase Pro | You decided this on 31 December. Only you can add the payment. Create a new organisation on Pro (from $25 a month), then ask for the live project to be moved into it. Why and how: [DECISIONS.md](product/DECISIONS.md), D-005 |
| 2026-12-30 | Backups of the live database | There were none when checked on 27 December. Until the live project moves to a paid Supabase plan, take one by hand every week and before each release |
| 2026-12-30 | Businesses moved back to pending on 29 December | Two questions: should the second Tecstellar account move to pending too, and should the 7 that still show a verified badge keep it? |
| 2026-12-30 | People stuck halfway through signup on 28 December | The fix is live. An email asking them to sign in (not sign up again) is written. Say yes to the text before it goes out |
| 2026-12-30 | GST on bills | For a creator with a GST number, the bill lists GST on top of the amount, but the total shows only what was paid. Which one is right? Ask your accountant |
| 2026-12-30 | After the 7-day Instagram deadline | Today a late creator is told in the app and listed in the console, and nothing else is blocked. Is that what you meant by "flagged"? |
| 2026-12-30 | Delivered, bounced and spam counts for email | Add a webhook in Resend and its secret. Admin → Emails shows a warning until then |

## To build later

Suggested in earlier chats and not started.

| Added | What | Note |
|---|---|---|
| 2026-12-30 | Save the Home searches that find nothing | Shows which questions to add. Goes with admin control 3 |
| 2026-12-30 | Use a creator's own links, with their pictures, in the page designs | The designs show only Instagram and YouTube there today. Goes with making the designs live |
| 2026-12-30 | LinkedIn check when the link is only in Contact info | Often fails, because LinkedIn mostly shows Contact info only to signed-in people. The link works in About. May only need clearer words in the app |
| 2026-12-30 | Share the level badge to an Instagram Story | May need a new app version |
| 2026-12-30 | Reminder when a creator has not posted for 3 days | Needs regular paid Instagram lookups for each creator |
| 2026-12-30 | Other packages with known security problems | Next.js is done. `npm audit` still lists others, mostly build tools; check which ones the live server really uses |

Phone alerts for every account signed in on one phone is in section G of the older list below.

## Done

Nothing yet.

---

Older setup tasks that need the owner (accounts, keys, dashboards) are in [OWNER_TODO_2026-10-07.md](operations/OWNER_TODO_2026-10-07.md). Some may be finished by now, so check before repeating them.
