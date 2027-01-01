# Admin CRM — how it works and how to run it

**Built:** 2026-09-17 · **Migrations:** 152–160 (applied on **dev** only)
**Plan it implements:** [../product/ADMIN_CRM_ANALYSIS_2026-09-17.md](../product/ADMIN_CRM_ANALYSIS_2026-09-17.md)
**How to extend it:** [../architecture/ADMIN_CRM_BUILD_GUIDE.md](../architecture/ADMIN_CRM_BUILD_GUIDE.md)

This is the operator's document: what each screen answers, what has to be
switched on before it is useful, and the safety rules around sending anything.

---

## 1. What is on the admin console now

Navigation is grouped (`apps/web/src/components/dashboard/sidebar.tsx`). Sections
fold, and the fold state is remembered per browser.

| Group | Screen | Answers | Source |
|---|---|---|---|
| Workspace | Overview | The original counters | `/api/admin/dashboard` |
| | **Founder dashboard** | Is the business working? Growth, liquidity, money, all vs the previous period | `admin_founder_dashboard` (158) |
| | Live activity | What is happening right now | 099 |
| | Analytics | Original growth chart + creator funnel | 098 |
| | **Daily metrics** | One row per day: users tab and marketplace/money tab | `admin_daily_metrics` (158) |
| | **Product analytics** | Both funnels, stage drop-off, retention cohorts, time-to-value | `admin_product_analytics` (158) |
| | **Customer tracking** | Everyone, their lifecycle stage, their value | `admin_customer_tracking` (159) |
| | **Incomplete signups** | Six places people stop, with a Nudge button | `admin_incomplete_signups` (159) |
| | **Deleted users** | Who left, why, what they had done | `admin_deleted_accounts` (153) |
| | **App activity** | DAU by platform, app versions, push reach, weekday × hour heatmap | `admin_app_activity` (159) |
| Marketplace | Campaigns / Projects / Requests | The existing consoles | unchanged |
| | **Marketplace analytics** | Campaign, project and request health; stuck projects | `admin_marketplace` (159) |
| | **Engagement** | Views, clicks, reveals, saves, notification read rates | `admin_engagement` (159) |
| | **Match system** | What people search for and fail to find | `admin_search_analytics` (160) |
| Payments | **Payments** | Both money flows: paid, failed, pending, abandoned | `admin_payments_ledger` (155) |
| | **Pro subscribers** | Who pays, who is about to lapse, MRR, churn, renewals | `admin_pro_subscribers` (155) |
| Engagement | **Broadcasts** | Compose / schedule / send push, in-app, tutorials, email | 157 |
| | **Reminders** | The one personal message a day: sent, arrived, came back, did it, who cannot be reached, and every switch. Guide: [REMINDERS.md](REMINDERS.md) | `admin_reminders_report` (286) |
| | **Leads** | People the team talks to before they sign up | `admin_crm_leads` (160) |
| People & support | Approvals, Users, Support, Reports, Feedback | unchanged | |
| Reports & logs | **Report builder** | Any whitelisted dataset → table → CSV | `admin_report_dataset` (160) |
| | **Error log** | What is breaking, for a non-developer admin | Sentry via `/api/admin/errors` |
| | **OTP logs** | Signup code delivery health, abuse, cost | `admin_otp_logs` (154) |
| System (super admin) | Health, Vendors, Observability, Rate limits, Email, Audit, Issues | unchanged | |

Every report is read through **one** route, `/api/admin/insights/<module>`, with
the module whitelisted in `apps/web/src/lib/admin-insights.ts`. Adding a report
is a row there plus a page — never a new query built from client input.

---

## 1a. One person, end to end (2026-10-07, migration 198)

**Click any person anywhere in the console** and you land on their page,
`/dashboard/admin/users/<id>`. Names link from Approvals (business rows and the
verification queue), Reports (both parties), Support (the open ticket), Feedback,
Campaigns (the brand), Incomplete signups, Live activity, the Audit log, and
every report table whose rows carry a `user_id`. One component does this
(`components/dashboard/admin/user-link.tsx`); a deleted account renders as plain
text rather than a link to a 404.

The page answers three questions, top to bottom:

| Question | Where | Built from |
|---|---|---|
| **Who is this?** | Header | profile, business/creator profile, contact, joined, last sign-in |
| **Where are they right now?** | "Right now" card | `lib/admin-user-lifecycle.ts`: one state (rejected · in a live project, flagged *stuck* if they've gone quiet · awaiting approval · gone quiet 30d+ · has completed work · still onboarding · set up, no deal yet), days since signup / last seen, live and completed projects, and a role-specific milestone track with dates |
| **How did they get here?** | **Journey** tab (opens first) | `admin_get_user_journey()` (migration 198): every trace they left, newest first, grouped by IST day |

The Journey merges ~25 tables into one list: sign-ins/sign-outs/password resets
(Supabase Auth's own log — empty until its database audit log is switched on,
see OWNER_TODO A3b), terms accepted, phone OTP, profile edits, portfolio,
profiles they viewed and who viewed theirs, shortlists, verification checks and
decisions, social-handle and work-email proof, campaigns posted and applied to,
requests, terms, projects, stage sign-offs, reviews, project payments, Pro
purchases and billing events, support tickets, feedback, reports and blocks (both
directions), app installs, every active day by platform, and **what the Influnet
team did to the account** (approvals, edits with the fields changed, nudges).
Filter by category, or tick *Only what they did* to hide what happened *to* them.

Nothing here is a new log: it reads the rows each feature already writes, so it
can't drift, and history goes back as far as each table does (active days from
152, devices from 156, and so on).

**Who sees what.** The Journey needs the *Users* section. Each source inside it
also needs the section that owns it elsewhere (Support → tickets, Moderation →
reports/blocks, App activity → devices/usage, Subscribers → Pro billing,
Approvals → verification, OTP → codes, Campaigns, Feedback). The admin's name on
"what the team did" entries, and console-view entries, need *Team*. Amounts, IPs
and admin emails are separate fields, so the hidden-field settings mask them.

**Applied on dev 2026-10-07.** Before 198 is applied, the Journey tab says so and shows the older
requests/projects/payments list instead of an empty page. That older list prints
payments in paise as if they were rupees (₹15,000 shows as ₹1,500,000); the
Journey prints them correctly.

**The Audit log** (super admins, and admins holding *Team* — never staff; it
sits in the Team nav group since 2026-10-07) now expands each row to the full record: before →
after for edits, IP, reason and raw metadata. The person an action touched shows
by name and links to their page, *Every action on this* filters to them, you can
filter by admin, and *Load older entries* walks the whole table instead of
stopping at the newest 250. Every admin route that changes data or exports it
writes a row; Team changes are written inside SQL (176).

**Check it:** `node --env-file=apps/web/.env.local tests/e2e/verify-198-journey.mjs`
against a running server, as the test admin.

---

## 2. Before it is fully useful

| # | Step | Why it matters | Who |
|---|---|---|---|
| 2.1 | **Apply migrations 152–160 to staging** (dev is done) | Nothing works without them. Each returns a specific 503 if missing | CI on merge to staging |
| 2.2 | **Set `CRON_SECRET`** on the container, `BROADCAST_ENDPOINT` as a repo secret, then **Connect timer** on the health page and switch the daily jobs on (section 4) | Without the address the database timer cannot call the server, and every daily job ships off | Founder |
| 2.3 | **Give each admin their own login** (`provision_admin`, 150) | The audit log cannot say who sent a broadcast if everyone shares one account | Founder |
| 2.4 | **Fix iOS push** (cert + APNs key — see APP_STORE_READINESS) | Push reaches Android only until then | Founder |
| 2.5 | **Ship the mobile OTA update** | Platform/app-version analytics, device registration, open tracking, in-app pop-ups and in-app deletion are all in the app bundle | Developer |
| 2.6 | Optional: **PostHog keys** | Only the web-analytics panel depends on them; everything else is database-derived | Founder |

**History starts when it ships.** DAU, retention cohorts, app versions, search
analytics, push delivery and deletions are recorded from the day the migration
is applied. The screens say so rather than showing a misleading empty chart.

---

## 3. Sending a broadcast

1. **Broadcasts → New broadcast.** Pick the kind (announcement / promotion /
   tutorial / reminder / system), write a title (≤65 chars — what fits on a
   lock screen) and a message (≤240).
2. **Pick channels.** Push, in-app, email. In-app has three styles: a card in
   the middle of the screen (the default), a text strip at the top, or a small
   note that slides in. Only the card has room for a poster, so a broadcast
   with an in-app poster is always the card. The app shows it on opening, on returning to it, and
   when it arrives while the app is open.
3. **Pick the audience.** The composer shows live counts as you choose: total,
   creators vs businesses, how many have the app installed, how many opted out.
4. **Save as draft**, then open it and **Test on my phone** — it goes only to
   your own devices, bypassing caps and quiet hours.
5. **Send now** or **Schedule** (once, daily, weekly or monthly at an IST time).
6. Watch the **delivery log**: sent, delivered (Expo receipt), opened, skipped
   with a reason, failed with the provider's error code.

**Use again** on any sent broadcast opens the form already filled in. Change what
you like and send: it goes out as a new broadcast, so the first one keeps its
results. A repeating one is copied as a single send. **Edit** does the same for a
draft, but changes the draft itself.

**The safety rules, all enforced server-side:**

- Quiet hours **21:00–09:00 IST** for announcements, promotions and tutorials.
  Those deliveries are held, not dropped, and go out at 09:00.
- Frequency cap: **one promotional push per person per day, three per week.**
- Opt-outs per category (Settings → What we send you, on web and mobile).
  Transactional messages — stage changes, payments, chat — are never affected.
- A send above **2,000 recipients** (`BROADCAST_APPROVAL_THRESHOLD`) needs a
  **second admin** to approve; you cannot approve your own.
- Admins are never in an audience.
- Every create, schedule, send, test, pause and cancel is written to the admin
  audit log.
- `vendor_expo_push` (Vendors screen) is the kill switch for all push.
- `BROADCAST_DRY_RUN=true` records everything and calls nothing. **Use it on
  dev, which holds real people's push tokens.**

**One person** (migration 243): choose "One person", search by name, username or
email, and pick them. It goes at once, at any hour, and the daily limit does not
apply. An opt-out still does, and admin accounts are never found.

**Groups** (migration 243): a send goes out in groups, 50 people every 30 minutes
unless changed. Test accounts go first, then the most recently active. Pause stops
the groups still waiting; Resume keeps the gaps. The database's own timer
(`broadcast_tick()`, every 5 minutes) sends each group, so it does not depend on the
GitHub schedule. A "Test accounts only" send skips the daily limit.

**Pictures** (migration 244): three, each with its own switch, shrunk in the browser
and kept in the `broadcast-images` bucket. Ready-made sets are in
`docs/design/broadcast-posters/`.

| Picture | Size | Where |
|---|---|---|
| Wide (`image_url`) | 1600 × 800 | The notification, pulled open |
| Small (`icon_url`) | 512 × 512 | Right of a closed notification, **only while the wide one is off** |
| In-app (`in_app_image_url`) | 1080 × 1350 | The card inside the app and website |

A push carries one picture: Firebase draws it large when open and shows its middle
square when closed. Two different ones need native Android code and a new app build.
The rule lives in `claim_broadcast_deliveries()` and `lib/broadcast-pictures.ts`; the
form's preview is drawn from the second. **Screens:** pick from the list in
`apps/web/src/lib/broadcast-links.ts`; a test checks each exists on web and app.

**Images:** shown on Android and in-app today. iOS needs a Notification Service
Extension, which is native code and therefore a new store build.

**Tutorials:** a broadcast of kind `tutorial` points at one of the 18 coded
guides in `packages/core/src/guides`; the id is validated against that registry.
Authoring brand-new guides from the admin is not built.

**SMS is not a channel.** Bulk SMS in India needs TRAI DLT registration (sender
header + pre-approved templates). Decide that separately; nothing here sends SMS.

---

## 4. The scheduled jobs

The database's own timer runs them (migration 251). **Dashboard → Admin → System
health → Scheduled jobs** (super admin) shows each one's last good run, what it
counted and, when it is not working, why.

| Job | When (IST) | Does | Switch |
|---|---|---|---|
| Clean-up | 03:00 | Deletes phone-code rows over 90 days, old read notifications, searches, ended sessions and broadcast rows, unfinished signups over 60 days, run records over 90 days. Plain SQL, needs no server | Off / Dry run (count only) / On |
| Daily summary email | 10:30, retried until 13:15 | Yesterday's numbers to every super admin | Off / Dry run / On |
| Reminders | 10:30, retried until 13:15 | Pro renewal (7, 3, 1 days and once after), and creators who signed up while Instagram checks were down | Off / Dry run / On |
| Service summary | 09:00, retried until 12:15 | Every service's state, what is left, this month's cost and recharge advice, to the Teams channel and by email | Off / Dry run / On |
| Broadcasts | every 5 min, when something is due | Sends and finishes broadcasts | The broadcast itself |
| Daily engine | every 10 min | First collab offers, whether each reel is still up, one reminder a day, and whether earlier ones arrived | First collab and Reminders screens |
| Waiting email | every minute, inside the server | Activity mail that went unseen | `notify_emails` flag |

- Daily messages send **nothing from 21:00 to 09:00**, and **to nobody** when more
  than 25 are due (`scheduled_jobs.max_people`). The run is recorded as blocked.
- A missing server address is recorded as `blocked`. A skipped job never looks
  like a good one.
- `job_health()` is the one read for alerting. `job_runs` holds counts only.
- **Stop one job:** set it to Off; it takes effect at the next tick.
  **Stop a timer:** `select cron.unschedule('influnet-maintenance');`
- `.github/workflows/admin-broadcasts.yml` still calls the broadcast route until
  the timer is connected on live. It fails loudly if a secret is missing.

The broadcast cycle is **idempotent** — deliveries are unique per
run/user/channel/device and claimed with `FOR UPDATE SKIP LOCKED` — so an
overlapping or repeated run cannot double-send.

### The morning service summary

Migration 257. Settings on the web app. Set the channel, an address or both: the
two fail separately, and the run record says which went. Every key is optional; a
service with none shows "Not set up here", never a guessed figure. The email
obeys the email switch, `EMAIL_ALLOWLIST` and the Resend kill switch.

| Setting | For |
|---|---|
| `TEAMS_DAILY_WEBHOOK_URL` | where the card goes. A secret: anyone with it can post |
| `SERVICE_SUMMARY_EMAILS` | who also gets it by email, comma-separated (up to 10). Server setting only, never a file |
| `AZURE_COST_TENANT_ID`, `_CLIENT_ID`, `_CLIENT_SECRET`, `_SUBSCRIPTION_ID` | Azure costs. Make the read-only sign-in with `scripts/setup-azure-cost-reader.sh` |
| `TWOFACTOR_API_KEY` | text message balance (the same key the `phone-otp` function holds) |
| `SENTRY_API_TOKEN` | Sentry reports used. A read-only key (`org:read`) is enough; `SENTRY_ORG` only if the key sees more than one |
| `POSTHOG_PERSONAL_API_KEY` + `POSTHOG_PROJECT_ID` | our own PostHog account instead of "not set up" |

The two Apify accounts are one row: the app moves to `APIFY_TOKEN_BACKUP` when
`APIFY_TOKEN` refuses, so the advice is about what is left across both.

Prices, renewal dates and plan limits are typed in on **System health → Service
plans**. Expected by month end = spent ÷ days passed × days in that service's
billing period.

**Reconciling by hand:** `POST /api/cron/broadcasts` with the bearer secret runs
one cycle immediately and returns what it did.

---

## 5. Privacy rules built into this

- **Deleted accounts** keep no name, email, phone or handle. They keep the role,
  dates, reason, city and aggregate counts, plus a keyed HMAC of email/phone (the
  key is an env secret, never in the database) so a re-signup can be recognised.
- **OTP logs** mask phone numbers for a normal admin; only a super admin sees
  them in full. Rows are purged after 90 days. Codes were never stored.
- **CSV exports** omit phone numbers and provider ids unless the caller is a
  super admin, and every export is audited with the filters used.
- **Search logging** stores structured filters and a result count only — never
  the typed query, which routinely contains a person's name.
- **Deletion is fail-closed:** if the tombstone cannot be written, the account is
  not deleted, so the report can never silently miss someone.
- A person with an **active project cannot delete their account** until it is
  completed or cancelled — that protects the other side of a paid deal.

---

## 6. Where the numbers come from

Everything is derived from the product's own tables, so a feature that forgets
to emit an event cannot make a report lie. Only six facts needed new storage,
because nothing else recorded them:

| Table | Migration | Why it had to exist |
|---|---|---|
| `user_daily_activity` | 152 | `last_active_at` is overwritten — yesterday's DAU was gone |
| `deleted_accounts` | 153 | Deletion is a hard cascade |
| `pro_orders` | 155 | A Pro checkout that was never paid left no row |
| `push_devices` | 156 | One token per account, no platform or version |
| `broadcast_deliveries` | 157 | Sends were fire-and-forget |
| `search_events` | 160 | Searches were not logged |

Two derived columns were added: `campaign_projects.completed_at` (completion was
previously approximated from `updated_at`) and `project_payments.failure_reason`.

**All days are IST.** Reports bucket by `Asia/Kolkata`, so a signup at 01:00 IST
counts on the right day.

---

## 7. Known limits

- **Cohort retention and DAU** only cover dates after 152 shipped.
- **Platform/app-version splits** stay "unknown" until the mobile OTA update is
  out and people open it.
- **Email opens and clicks** are not tracked — Resend delivery status only.
- **Chat volume** is not in these reports: messages live in GetStream, not
  Postgres.
- **Web analytics** (pageviews, referrers, Web Vitals) still needs PostHog keys.
- **Reports scan base tables live.** That is correct and fast at today's size; if
  the platform grows an order of magnitude, add the nightly rollup table
  described in the build guide (§6.3 of the analysis) rather than un-deriving
  anything.
- The **"Commission"** section of the client's reference console has no
  equivalent: Influnet takes no cut of creator payments. Revenue is Pro.

## The first collab runs by itself (migration 300)

The owner's rule, 2027-01-01: post one reel, get Pro free, **keep the reel up**. The view
goal is a challenge and never a condition. Nobody on the team has to call or review.

- **Pro starts alone.** The link is read when it is sent, and again by the timer until it
  is right: their account, posted after they said yes, `@influnet`, `#ad`. Whether the
  video really shows Influnet, a machine cannot tell: open a reel now and then.
- **Every reel is looked at daily** with Instagram's free oEmbed address
  (`lib/reel-lookup.ts`). Missing twice, an hour apart: they are told in the app, by
  notification and email, and have `grace_days` (2) to put it back. Then the free time
  that is left is taken back. If the reel returns, so does that time. Days they paid for
  are never touched.
- **"I could not tell" is never "gone".** Only Instagram's own "No Media Match" counts, and
  only while a famous post is found at the same moment. If more than half of five or more
  reels vanish at once, the run is not believed. The settings card says when Instagram
  did not answer.
- **Needs us** is short: somebody asked for help, a call back is due, or a plan that renews
  by itself needs its free time added (or taken back) by hand.
- **Reach one person:** open them and write under "Message them in the app". It lands in
  their Influnet Support chat with a notification and an email, and the answer comes to
  Support. Tick several to send each the letter for their step.
- Views and screenshots are saved as sent. Nobody checks them, and nothing depends on them.
- Test: `tests/e2e/verify-224-first-collab.mjs`, with a stand-in for Instagram.

## First collab screens: words and pictures from the console

**First collab & nudges > See and edit the screens** shows every page of the first
collab as creators see it, with each text and picture next to it (migration 290).

- The phone is the app itself, `/m/first-collab/preview`, in a frame with a made-up
  creator. It runs signed out, so it can never read, change or end anyone's login. It
  needs the app inside the website (`WEB_PHONE_APP=1`); without it the page still edits.
- All words are in `packages/core/src/first-collab-text.ts`, built into the app. The
  server sends only what differs, inside `GET /api/first-collab`. An edit costs no extra
  request, reaches people within a minute, and an offline app still has its words.
- `{goal}` and the like are filled in per creator. Goals, days, the reward and prices are
  settings, never text. `#ad` and `@influnet` cannot be removed where they are needed.
- Publishing adds a version. Nothing is overwritten; an older one can be brought back.
- A new text: add a key to `COLLAB_TEXT`, use `collabSay()`. An app from before it was
  added shows its own words until it updates.

## Support answers simple questions by itself

`packages/core/src/support-auto.ts` (migration 291) answers a question it knows from the
help list (`app-help.ts`) at once, marked "Automatic answer", with two buttons: That
helped, Talk to a person. No AI.

- To a person at once: anything about something broken, money that went wrong, safety, a
  long message, a phone number, the topic "Something is broken", any doubt, any error.
  Never twice the same answer, three at most, and never once a person has written.
- `support_tickets.auto_state`: `answered` / `helped` were handled without the team and
  have their own tab. `person` or empty is work for the team.
- To teach it an answer, add a question to `app-help.ts`; Home's search learns it too.
- Off switch, no deploy: `support_auto` in `feature_flags`. No row means on.

## Checking a business (migration 301)

**Approvals** has two lists for businesses.

- **Businesses to check.** They sent their details and are waiting for you. The soonest promise is
  first: "Answer today" is due by 7 in the evening, "Late" is past it. Press **Open** to see a paper, a
  photo or the place on a map. Every opening is written in the audit log. Then choose:
  - **Approve**: they get the tick, and can post campaigns.
  - **Ask for one fix**: write what is wrong and pick what they have to send again.
  - **Reject**: write why. They may send new details later, and then come back to this list.
- **Businesses not finished.** They joined but have not sent enough. Pick some or all and press
  **Ask for what is missing**. It sends nothing when the day's email limit would hold the emails back. It first says how many would be asked and who is left out (asked in the
  last 3 days, suspended, test accounts), and sends only after you say yes. Not between 9 in the
  evening and 9 in the morning. To try it, pick only test accounts.

What is enough: one registration paper, or any two of GST number, website or social page, office
location, photo with the name board, confirmed company email. Look at whether the name on the paper
matches the business. A GST number can be looked up free on the government's GST site.

Opening files needs **manage** on Approvals, and is refused to anyone who has email, phone or
location hidden, because a paper shows all three.

