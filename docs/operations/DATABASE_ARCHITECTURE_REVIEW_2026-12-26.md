# Database and query review — 2026-12-26

Written when the Android app passed 100 installs. Question: with real users
arriving, where are the weak points in the architecture, the database and the
queries, and what exactly should change?

Builds on [SCALING_PLAN_2026-12-23.md](SCALING_PLAN_2026-12-23.md) (missing
indexes, campaign board, Home, row rules, Redis, Azure move). Nothing here
repeats that work; where an item is already listed there it says so.

## Result: built the same day, live on dev

All eight items shipped to `dev` on 2026-12-26 (cbe19d3a to 89ca4ca6, migrations
220, 221 and 222). Not on staging yet. The text below is the review as written
before the work.

| Call on dev, median of 15 | Before | After |
|---|---|---|
| Messages list, brand | 1,023 ms | 189 ms |
| Messages list, creator | 1,083 ms | 195 ms |
| Requests list, brand | 472 ms | 175 ms |
| Requests list, creator | 492 ms | 178 ms |
| Home, brand | 377 ms | 343 ms |
| Home, creator | 528 ms | 492 ms |

Repeat with `tests/e2e/timing-lists.mjs`. The stage, payment and preview rules are
checked by `tests/e2e/verify-222-stages-payments.mjs` (real API, dev database) and
`supabase/tests/stage_payment_preview_test.sql`.

Different from the plan below:

- **Profile views are not deleted.** Lifetime view totals count those rows.
- **The clean-up is built but does not run by itself yet.** The daily maintenance
  workflow skips itself until the GitHub secrets `MAINTENANCE_ENDPOINT` and
  `CRON_SECRET` exist.
- **A second captured payment is kept as `duplicate`**, shown as "Paid twice" in
  Admin > Payments. The refund is manual.
- **Payments, account deletion, session management and admin routes still ask
  Supabase about the login each time.** Everywhere else a banned account keeps
  working until its token runs out, at most an hour.

## Short answer

- **Nothing is close to a limit at 100 users.** One open app makes about one
  background call a minute plus the screens the person opens: 100 users is
  roughly 2 requests a second at peak. The live site answers public pages in
  28–84 ms (measured from outside, 2026-12-26).
- **The live database is current** through migration 215, so the 12-23
  improvements are in front of real users (checked by calling 214's and 215's
  functions on the live project).
- **The work now is latency and growth-proofing**, not capacity: three screens
  are slow, every user action waits on Expo and Resend, every API call makes an
  extra trip to Supabase Auth, and six tables grow forever.

## How this was checked

| Source | What it gave |
|---|---|
| All 216 migrations replayed in order by a script | today's policies, foreign keys and indexes (not their history) |
| Route code in `apps/web/src/app/api` | queries per request, what runs one after another, page sizes |
| Mobile app code | background polling and live subscriptions per open phone |
| Timings on dev with audit personas (15 runs each) | per-request cost of each part |
| Public timings on `staging.influnet.io` | live health |

Limit: the Supabase access token in `.env.local` is rejected, so there is no
slow-query log or `EXPLAIN` from the live database in this review. The first
owner step below fixes that.

## Measured on dev (signed in, from India)

| Call | p50 | p90 | Note |
|---|---|---|---|
| Supabase Auth `getUser` | 149 ms | 169 ms | paid on **every** API call |
| One-row database read | 155 ms | 190 ms | same network distance, for scale |
| `/api/projects`, `/api/campaigns`, `/api/notifications` | 162–174 ms | ≤181 ms | fine |
| `/api/notifications/summary` (polled every minute) | 177 ms | 461 ms | fine |
| `/api/home` creator / brand | 562 / 325 ms | 591 / 374 ms | |
| `/api/collabs` (Requests tab) | 462–468 ms | 714 ms | **slow, fixable** |
| `/api/conversations` (Messages tab) | 1006–1010 ms | 1180 ms | **slowest screen** |

## Fixes, in order

### 1. User actions wait for the push and the email (do first)

**Where:** `notifyUser()` in `lib/notify.ts:273` inserts the notification, then
`await sendPush(...)` (HTTP to Expo), then `await maybeEmail(...)` (HTTP to
Resend), one after another. 25 call sites await it, 10 of them in
`api/projects/[id]/route.ts` (sign-off, advance, completion), 4 in
`api/collabs/route.ts` (send, accept), and 1 in the **Razorpay webhook**.

**Effect:** every sign-off, accept and proposal is slower by Expo's and
Resend's response time. If either is slow or down, the user's action hangs, and
a slow payment webhook makes Razorpay retry.

**Fix:** keep the `notifications` insert awaited (the in-app row is the record),
and move push and email after the response with `after()` from `next/server`
(see `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md`):

```ts
// lib/notify.ts
import { after } from 'next/server';
// ...after the insert succeeds:
after(async () => {
  await sendPush(sb, input.userId, input.title, input.body ?? '', input.link ?? null);
  await maybeEmail(input);
});
```

Call sites stay unchanged. Cron routes and scripts that call `notifyUser`
outside a request need a plain `await` path (pass `{ inline: true }`).
Test: a unit test that a hanging push does not delay the route's response.

### 2. Every API call asks Supabase Auth who the caller is

**Where:** `loadIdentity()` in `lib/api.ts` calls `supabase.auth.getUser()`,
which is a network call to the Auth server, on every signed-in request
(measured 149 ms from here; less from Azure, but always one extra trip and one
more service that can fail).

**Why it can change:** both projects already sign tokens with ES256 keys (their
`/auth/v1/.well-known/jwks.json` lists one), and the installed
`@supabase/auth-js` 2.110.7 has `getClaims()`, which verifies the token locally
against the cached public key.

**Fix:** in `loadIdentity()`, use `supabase.auth.getClaims()` and take the user
id from `claims.sub`. Keep `getUser()` for the few places that must know the
account still exists this second: payments, account deletion, admin
(`withAdmin`), and sign-in limits.

**Trade-off to accept knowingly:** a token stays valid until it expires (1 hour)
even if the account is deleted or banned. Influnet already ends sessions itself
through `claim_account_session` (re-checked per replica), which covers sign-out
and login limits. For bans, also revoke the user's refresh tokens.

### 3. Messages tab takes a second

**Where:** `api/conversations/route.ts` GET runs six steps one after another:
participants → conversations (with every participant and the last message) →
pins → **Stream `queryChannels`** (a call to Stream's servers on every list
load) → projects → partner profiles → business and creator names. There is no
page size: everything the user has ever had comes back.

**Fix:**
1. Run in parallel what does not depend on the previous step: pins and projects
   with the conversations read (`Promise.all`).
2. Stop calling Stream on every list load. `api/stream/webhook` already receives
   each new message: write `last_message_at` and a short `last_message_preview`
   onto `conversations` there, and sort and show those.
3. Page size 30, newest first, with a `before` cursor.
4. Replace `conversations.select('*', …)` with the columns the list shows.

Expected: one or two database rounds and no outside call, a few hundred
milliseconds instead of one second. (Also item 1 of the 12-23 plan.)

### 4. Requests tab: two independent reads in a row, no page size

**Where:** `api/collabs/route.ts` GET reads `collab_requests` (all columns, all
time, both directions), **then** `campaign_projects`, then business approval.
The first two do not depend on each other.

**Fix:** `Promise.all` the first two; name the columns instead of `*`; page size
50 with "show older". Saves one database round each time the tab opens.

### 5. Six tables grow forever

The daily maintenance job (`api/cron/maintenance`) only purges OTP logs older
than 90 days. Nothing trims these, and each grows with every visit, search or
login:

| Table | Grows on | Suggested rule |
|---|---|---|
| `notifications` | every event for every user | delete read rows after 180 days |
| `profile_views`, `profile_visits`, `business_profile_views` | every profile open | keep 13 months of rows; roll older into daily counts per profile |
| `search_events` | every search | 90 days |
| `account_sessions` | every sign-in | ended rows after 90 days |
| `broadcast_deliveries` | every broadcast × every device | 180 days |
| `project_activity` | every project action | keep (it is the project's history) |

**Fix:** one SQL function `purge_old_rows()` (`SECURITY DEFINER`, deletes in
batches of 5,000 so it never locks a table for long), called from the existing
maintenance cron next to `purge_old_otp_logs`. Roll profile views up **before**
deleting them, because Home and the admin reports read them. (12-23 plan item 4.)

### 6. Indexes missing on columns used when deleting accounts or projects

59 foreign keys have no index. Most are admin columns (`created_by`,
`approved_by`), which are harmless. These matter: when a profile or project is
deleted, Postgres checks every referencing table, and without an index it reads
the whole table each time. Small today, slow at 50k rows.

```sql
CREATE INDEX IF NOT EXISTS project_activity_actor_idx        ON public.project_activity (actor_user_id);
CREATE INDEX IF NOT EXISTS project_stage_entries_author_idx  ON public.project_stage_entries (author_user_id);
CREATE INDEX IF NOT EXISTS project_stage_items_done_by_idx   ON public.project_stage_items (done_by);
CREATE INDEX IF NOT EXISTS project_payments_payer_idx        ON public.project_payments (payer_id);
CREATE INDEX IF NOT EXISTS project_proposals_proposed_by_idx ON public.project_proposals (proposed_by);
CREATE INDEX IF NOT EXISTS reviews_from_user_idx             ON public.reviews (from_user_id);
CREATE INDEX IF NOT EXISTS profile_views_viewer_idx          ON public.profile_views (viewer_user_id);
CREATE INDEX IF NOT EXISTS profile_visits_visitor_idx        ON public.profile_visits (visitor_user_id);
CREATE INDEX IF NOT EXISTS business_profile_views_viewer_idx ON public.business_profile_views (viewer_user_id);
CREATE INDEX IF NOT EXISTS campaign_projects_conversation_idx ON public.campaign_projects (conversation_id);
CREATE INDEX IF NOT EXISTS user_reports_project_idx          ON public.user_reports (project_id);
CREATE INDEX IF NOT EXISTS manual_payments_project_idx       ON public.manual_payments (project_id);
CREATE INDEX IF NOT EXISTS shoot_reminders_project_idx       ON public.shoot_reminders (project_id);
CREATE INDEX IF NOT EXISTS shoot_reminders_personal_idx      ON public.shoot_reminders (personal_project_id);
CREATE INDEX IF NOT EXISTS verification_jobs_user_idx        ON public.verification_jobs (user_id);
```

Check each name against the live schema first (`\d table`): a composite index
starting with the same column already covers it.

### 7. Database backstops for the money and consent bugs

From [BRUTAL_FLOW_TEST_2026-12-25.md](BRUTAL_FLOW_TEST_2026-12-25.md). The app
checks these rules, but the database does not, so a race or a direct API call
gets past them:

- **One paid row per stage:**
  `CREATE UNIQUE INDEX project_payments_one_paid_per_stage ON public.project_payments (project_id, stage_key) WHERE status = 'paid';`
  First mark the duplicate on project 563 (dev) as `duplicate`, or the index
  will not build. Check live for duplicates before applying there.
- **Stage changes only through the sign-off functions:** a trigger on
  `campaign_projects.current_stage` that refuses changes not made inside
  `record_stage_signoff()` or the service path (security run 3, M-1).
- **Completion flags under a row lock:** an RPC that sets only the caller's own
  flag (brutal test bug 4), the same pattern as migration 114.

### 8. Live updates: fine now, plan the switch

Each open app keeps 5 Realtime channels with 7 table subscriptions
(`lib/realtime.ts`): notifications, collab_requests ×2, campaign_projects ×2,
profiles, user_blocks, plus 3 more on an open project. Supabase checks each
change against every subscriber's row rules on a single worker. That is no
problem at 100 users, but becomes the first wall at a few thousand concurrent
apps, and the plan's concurrent-connection quota caps it earlier.

**Now:** check the Supabase plan's Realtime connection quota against expected
concurrent users. Drop the `profiles` UPDATE subscription, which fires on every
profile save; the one-minute summary poll already covers it.
**Later (about 1,000 concurrent apps):** switch from table subscriptions to
Realtime **Broadcast** sent from database triggers on a per-user topic, which
does not re-check row rules for each subscriber.

### 9. Row rules that call a lookup function per row

214 rewrote `auth.uid()` and `is_admin()` to run once per query. Still per row:

- `is_conversation_participant(id)` in 7 conversation policies;
- `social_account_proven(...)` in `social_snapshots_public_read`, which is
  readable signed out;
- `is_blocked_pair`, `crosses_test_boundary` and `hidden_test_account`, on
  insert, which is fine.

These are `SECURITY DEFINER` SQL functions, which Postgres cannot inline, so
each row runs a small indexed lookup. That is fine today. When a list query on
those tables appears in the slow-query log, rewrite the conversations policies
as `id IN (SELECT conversation_id FROM conversation_participants WHERE user_id = (SELECT auth.uid()))`.

The 12 storage policies (avatars, logos) were outside 214's rewrite because
they live in the `storage` schema. They only run on uploads, so they are low
priority.

### 10. Smaller items

- `/api/health` queries the database on every call (12-23 plan item 5).
- Upstash Redis: the staging deploy passes the two `UPSTASH_*` secrets, so
  check they are actually set. Without them each replica keeps its own rate-limit
  counts.
- Lists that still name `*`: `collab_requests`, `conversations`. Naming columns
  cuts bytes and the column-grant risk described in `AGENTS.md`.

## Owner steps (things code cannot do)

- [ ] New `SUPABASE_ACCESS_TOKEN` (the one in `.env.local` is rejected). Without
      it nobody can read the live slow-query log or run `EXPLAIN` on live.
- [ ] Weekly: Supabase dashboard → Reports → Query performance on the live
      project. Bring the top 5 by total time into this file.
- [ ] Check the plan's Realtime connection and egress quotas against
      expected installs.
- [ ] Confirm `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` exist in
      the `staging` GitHub environment.

## Suggested order of work

| Step | Items | Size | Needs migration |
|---|---|---|---|
| 1 | 1 (notifications after response), 4 (Requests tab) | small | no |
| 2 | 7 (payment and stage backstops), with the brutal-test fixes | medium | yes |
| 3 | 3 (Messages tab, preview stored from the Stream webhook) | medium | yes (2 columns) |
| 4 | 2 (local token check) | small, careful review | no |
| 5 | 6 (indexes), 5 (retention job) | small | yes |
| 6 | 8 (drop the profiles subscription; Broadcast later) | small now | later |

Each step should land with a timing before and after (dev, same personas) in
this file.
