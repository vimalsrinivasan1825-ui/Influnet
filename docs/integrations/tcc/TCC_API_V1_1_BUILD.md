# Upgrade Influnet's TCC Data API to 1.1

Influnet's TCC API (migration 202, commit cc4b4534) passes TCC's 1.0 checks. TCC's new Overview needs more: history (sign-ups, deletions, premium bought and cancelled, renewals, money per day), deleted accounts and plan dates. Influnet already stores all of it. This file says where it is and what to build.

The contract is `TCC_DATA_API_V1_1.md` in this folder (copied from the TCC repo, `docs/client-api-guide/`). Where this file and the contract differ, this file wins for Influnet. Where either differs from the code or the database, trust the code and say so.

## Rules (same as the 1.0 build)

- Work on `dev` only. Never commit to `staging` or `main`. Commit or push only when asked.
- Read `AGENTS.md` and the Next.js docs in `node_modules/next/dist/docs/` before writing route code.
- Read only: TCC never writes to Influnet. Every new piece is a `SECURITY DEFINER` function granted to `service_role` only, like `tcc_customer_facts`.
- Other people's uncommitted files are in the working tree. Do not stage, edit or delete them.
- Never print or commit a key. Never run anything that sends email, SMS or push.
- New migration: `203_tcc_data_api_v1_1.sql`. Don't edit 202.

## What to build

### 1. Deleted accounts as stubs (`public.deleted_accounts`, migration 153)

Today `parseListParams` accepts `include_deleted` and ignores it ("the tombstone holds no name or phone"). TCC wants exactly that tombstone.

- When `include_deleted=true`, `customers` also returns one stub per `deleted_accounts` row, in the same `updated_at, id` order and cursor as live customers (use `deleted_at` as its `updated_at`, `user_id` as `id`).
- Stub shape: `id`, `app: "influnet"`, `account_status: "deleted"`, `deleted_at`, `registered_at` (= `signed_up_at`), `updated_at` (= `deleted_at`), `last_active_at`, `city`. Every other field `null` (`name`, `phone` included).
- Easiest: a second function `tcc_deleted_facts(p_updated_since, p_after_updated_at, p_after_id, p_limit)`, merged with live rows in `query.ts` before the limit is applied. Or a `UNION ALL` inside a new version of `tcc_customer_facts`. Either way the cursor must stay one ordered stream.
- `customers/{id}` for a deleted id returns the stub. `customers/lookup` never returns stubs (no phone).
- Only `role = 'influencer' | 'business_owner'` rows, the same people the live list covers.

### 2. Plan dates (`subscriptions`, `billing_events`, migration 115)

Pro is bought by influencers through Razorpay. Events are in `billing_events` (`kind` like `payment.captured`, `user_id`, `received_at`, the provider's `payload`).

| Field | Source |
|---|---|
| `plan.started_at` | The first captured Pro payment of the **current** paid run: earliest `billing_events.received_at` with `kind = 'payment.captured'` for that user after the last gap in paid access. If that's hard, the first captured Pro payment ever is acceptable. Say which you chose in the handover. |
| `plan.renews_at` | Already sent (`subscriptions.current_period_end`, unless cancelling). Keep it. |
| `plan.cancelled_at` (new) | For a user now on free who paid before: when paid access ended (`current_period_end` after `cancel_at_period_end`, or `grace_until` after `halted`, or the cancellation event's time). `null` while paid or never paid. |
| `plan.monthly_value` | Already sent (`billing_settings.pro_price_paise`). If Pro is ever sold yearly, divide by 12. |

Add `started_at` and `cancelled_at` to the facts row and map them in `serialize.ts` (`toCustomer`, the `plan` block).

### 3. `GET /api/tcc/v1/stats/daily` (new route)

Route: `apps/web/src/app/api/tcc/v1/stats/daily/route.ts`, behind `withTccKey` like the others. Function: `tcc_daily_stats(p_from date, p_to date)` returning one row per India day (`generate_series`, so zero days are included).

| Column | How to count it in Influnet (India days: `(ts AT TIME ZONE 'Asia/Kolkata')::date`) |
|---|---|
| `signups` | Influencer and business accounts created that day. Count **deleted ones too** (from `deleted_accounts.signed_up_at`), so past days don't shrink when someone deletes. |
| `deletions` | `deleted_accounts.deleted_at` that day. Influencer and business roles only. |
| `active_users` | Distinct users active that day if Influnet logs per-day activity. If it only keeps `last_active_at`, return `null`. Don't guess. |
| `premium_started` | Users whose first captured Pro payment (of a paid run) fell that day. |
| `premium_cancelled` | Users whose paid access ended that day (same rule as `plan.cancelled_at`). |
| `renewals` | Captured Pro payments that day that were not a user's first of the run. |
| `revenue` | Sum of captured Pro payment amounts that day in rupees, minus refunds that day. Project payments from brands are **not** Pro revenue: leave them out, or ask the founder. |

Rules: `from`/`to` are `YYYY-MM-DD`, inclusive, at most 400 days, `to` defaults to today in India. Bad input → `400 invalid_request` with the guide's error shape. Return `{ app, timezone: "Asia/Kolkata", currency: "INR", days: [...] }` oldest first.

### 4. `/meta` lists what it supports

In `meta/route.ts` set `api_version: "1.1"` and add:

- `endpoints`: `["meta", "customers", "customers/{id}", "customers/lookup", "stats/daily"]`
- `fields`: every record field Influnet fills when it has the value. **Leave out `pincode` and `acquisition_source`.** Influnet doesn't record them, and stating that is better than an empty field TCC can't explain.
- `stats_since`: the earliest India day with data (Influnet's first sign-up).

Keep the list in one constant in `serialize.ts` so a field added later is listed in one place.

### 5. Smaller fixes found on 16 Dec

- `preferred_language` is set for 44% only because only the first of `languages` is checked against TCC's list. Pick the first language in the list that TCC supports, not just the first one.
- `app_version` and `platform` are 13%. If the mobile app reports them anywhere (a device or session table), fill them. If not, leave them.
- `account_status` is always `"active"`. If admins can suspend or ban an account, return `"blocked"` for those. If there is no such state, leave it as is and say so.

## Tests

- Unit (`apps/web/tests/unit/tcc-api.test.ts`): stub serialization (no name, phone or email), `plan.cancelled_at` rules, `stats/daily` parameter checks (bad dates, over 400 days, default `to`).
- Integration (`apps/web/tests/integration/tcc-api.test.ts`), on a dev database with test rows only:
  - a deleted user appears as a stub with `include_deleted=true` and not without it;
  - paging across live and deleted rows returns each exactly once;
  - `stats/daily` counts match the test rows for sign-ups, deletions, a first payment, a renewal and a cancellation;
  - every day in the range is present.
- Run `tcc-check.mjs` against the dev API: no failures.
- Regenerate `docs/api/openapi.json` (`scripts/generate-openapi.mjs`).

## Done when

- [ ] Migration 203 applied on dev, functions granted to `service_role` only
- [ ] Deleted stubs, `plan.started_at`, `plan.cancelled_at` in `customers`
- [ ] `stats/daily` live on dev with zero days included
- [ ] `/meta` says `1.1` with `endpoints`, `fields`, `stats_since`
- [ ] Tests pass, `tcc-check.mjs` no failures
- [ ] Short note added to `TCC_HANDOVER.md`: what changed, which `started_at` rule was used, anything Influnet can't supply
