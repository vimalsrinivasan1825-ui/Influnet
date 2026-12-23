# Scaling plan: ready for creator traffic (2026-12-23)

Written before a wave of influencer mentions. Covers what was slow, what is fixed, whether to
move from Supabase to Azure Postgres, how to keep the bill predictable, and what the owner must do.

## Decision in short

1. **Do not move the database before the launch wave.** The database was slow because of missing
   indexes and repeated queries, not because of Supabase. Those are fixed.
2. **Keep the Supabase spend cap on**, and set usage alerts. That removes the surprise bill.
3. **Add shared Redis now.** The live app already ran 5 copies at once in the past week, and
   without Redis each copy counts rate limits alone.
4. **Prepare the Azure move as a separate project**, started by one of the triggers below.

## What was slow and what changed

Database timings are from a local Postgres 16 filled with 50,000 users, 2M notifications,
300,000 requests and 100,000 projects. They show the shape of the problem, not live latency.

| What | Before | After |
|---|---|---|
| Campaign board with count | 827 ms | 16 ms |
| My applications | 239 ms | 0.2 ms |
| Notifications list | 139 ms | 0.3 ms |
| Home, trips to the database | about 12, one after another | 2 rounds |
| Rate-limit statistics | 1 database write per limited request | 1 batch every 15 s |

Two got slightly slower, both still tiny: unread count 0.08 to 0.23 ms, project activity 1.1 to 1.6 ms.

Public creator profiles, the page creators put in their bio, measured on dev (0.25 CPU, 1 burst of
400 pages, 40 at a time, from one laptop):

| | Before | After |
|---|---|---|
| Pages per second | 14 | 44 |
| Middle visit during the burst | 3.0 s | 0.6 s |
| Quiet visit | 102 ms | 17 ms |

On one laptop with a production build, the same change was about 5x (about 370 to 1,830 pages a
second). The live app has twice dev's CPU per copy and up to 10 copies; it has **not** been load tested.

How it works now: signed-out visitors share one rendered page, remade at most every 30 seconds. An edit
or deletion shows to them within about two minutes. Anyone logged in still gets the live page.
If the database drops out briefly, recently visited profiles keep working.

Also changed: per-IP signup limits were raised, because many people on one mobile network share an
address. The per-number SMS limit is unchanged. Social scraping and SMS cost money per use, so watch
both during the wave.

## Supabase or Azure Postgres

The schema itself moves easily: all 209 original migrations ran with no errors on plain Postgres 16.
The work is in everything Supabase does around the database:

| Supabase gives us | Used by | On Azure |
|---|---|---|
| Login (passwords, sessions, reset emails) | web, app, 79 calls | Run Supabase Auth ourselves, or change provider |
| Data API with row rules | 471 table reads/writes, 114 function calls | Run PostgREST ourselves, or rewrite the calls |
| Live updates | web and app | Run Supabase Realtime ourselves, or replace it |
| File storage (`social-cache`) | profile pictures | Azure Blob Storage |
| `phone-otp` edge function | signup | Move into the web app |

Monthly cost, South India list prices (Azure price list, 2026-12-23), before tax and storage:

| Item | Per month |
|---|---|
| Azure Postgres, 2 vCPU 8 GB (D2ds v5) | about $203 |
| Same with a standby for failover | about $406 |
| Three small containers for login, data API, live updates | up to about $118 |
| **Azure total without failover** | **about $320** |
| Supabase Pro, starting price | $25 |

Supabase Pro charges beyond its allowance: $0.09 per GB of traffic after 250 GB, and $10 per 1,000
live connections after 500. A bigger database machine there is an extra charge. So Azure costs more
until Supabase's bill passes roughly $300 a month, and we would run the login service ourselves.

### Move when one of these is true

- Supabase costs more than $300 a month for two months.
- A client or legal rule requires the data in the company's own Azure account.
- We hit a Supabase limit that money does not fix.

### How to move, without a big-bang switch

1. **Prepare.** Move the picture bucket to Blob Storage and `phone-otp` into the web app. Useful anyway.
2. **Copy.** Build the Azure database from the migrations, with self-hosted Auth, PostgREST and Realtime
   using the same signing key, so nobody is logged out. The app code stays the same: only the address changes.
3. **Rehearse on dev.** Run the end-to-end suite and a load test there for two weeks.
4. **Keep in step.** Replicate live data to Azure continuously.
5. **Switch.** Short read-only window, compare row counts, change the address, keep Supabase running as the way back.
   Installed apps have the Supabase address built in, so put it behind our own domain first and ship that app update
   well before the switch.

`docs/architecture/FUTURE_MIGRATIONS.md` suggests Prisma with Azure SQL or MySQL. Do not follow it: that
would mean rewriting over 200 database functions and every access rule.

## Rate limits and Redis

Limits work today without Redis, but per copy. With 5 copies a limit of 60 behaves like up to 300.
The code already supports Upstash Redis; both deploy workflows pass its settings when the secrets exist.
Upstash lists 500,000 commands a month free, then $0.20 per 100,000.

## Next improvements, in order

1. `/api/conversations` reads in sequence and has no page size. `/api/projects` loads every column of every project.
2. The media-kit page does not use the shared copy yet.
3. Scale rule: the live app has none set, so Azure's default (10 requests at once per copy) decides. Keep 2 copies
   warm during the wave.
4. Nothing deletes old notifications, visits or activity rows. Add a retention job before they matter.
5. `/api/health` queries the database on every call.
6. Load test the live setup at a quiet hour, agreed in advance.
7. `cancellation_test.sql` calls an old version of `cancel_project` and fails. It failed before this work too.

## Owner steps

- [ ] **Release:** approve the `dev` to `staging` pull request. Until then real users have none of this.
      It also sends the new app Home to every phone on version 1.0.2.
- [ ] **Redis:** create an Upstash database (Mumbai or Singapore), then add `UPSTASH_REDIS_REST_URL` and
      `UPSTASH_REDIS_REST_TOKEN` as secrets in the GitHub `staging` environment.
- [ ] **Bill:** Supabase, Organization, Billing: check the live project is on Pro, the spend cap is on, and add a usage alert.
      With the cap on, Supabase restricts service instead of charging if we stay over, so watch usage during the wave.
      In Azure, add a budget alert too.
- [ ] **Token:** `SUPABASE_ACCESS_TOKEN` in `apps/web/.env.local` is rejected as invalid. Create a new one; without it nobody can
      read live database statistics or apply a migration by script.
- [ ] **Third parties:** check Stream Chat, Apify, 2Factor and Resend plan limits against expected signups.

## Changing ownership

Do this after the wave, in this order, because deploys depend on it:

1. New owner gets admin on GitHub, Azure, Supabase, Expo, Apple, Google Play, Razorpay, Stream, Resend, 2Factor, Apify, Sentry
   and the domain (list in [ACCESS_INVENTORY.md](ACCESS_INVENTORY.md)).
2. Transfer the GitHub repository. Check that branch rules, the three environments and their secrets came across.
3. Update the Azure login that GitHub Actions uses if it names the old repository.
4. Deploy dev, then staging, from the new home.
5. Rotate every key that was ever pasted in a chat, then remove the old owner.

Full sign-off list: [HANDOVER.md](HANDOVER.md).
