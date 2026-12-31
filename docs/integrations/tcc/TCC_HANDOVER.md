# Influnet → TCC: handover note

## Address and key

- Base URL: `https://staging.influnet.io/api/tcc/v1/` (the live Influnet).
- Dev: `https://dev.influnet.io/api/tcc/v1/`. Use **Test connection** only. Never press Connect with it: it would load test accounts into the calling lists.
- Make the production key yourself, with the live project's env file, and send it separately from the address:

```bash
node --env-file=apps/web/.env.staging scripts/tcc-create-key.mjs --name "TCC production"
```

- Revoke or list:

```bash
node --env-file=apps/web/.env.staging scripts/tcc-revoke-key.mjs --list
```

```bash
node --env-file=apps/web/.env.staging scripts/tcc-revoke-key.mjs --prefix influnet_live_XXXXXXXX
```

Rate limit: 120 requests a minute per key. Without Upstash the limit is per server replica.

## Fields that are always or often `null`

- `pincode`, `acquisition_source`, `plan.started_at`: Influnet does not record them.
- `alt_phone`: only businesses with a second, different contact number.
- `preferred_language`: creators only, and it is a content language, not an app language.
- `state`: only full state names picked at signup.
- `last_active_at`: accurate to about 30 minutes.
- `plan.monthly_value`: what they paid, per month of what it bought (a year for ₹999 is 83.25; given free is null).
- `payment_due.amount`: today's list price, which is what paying again costs.

## How `updated_at` works

It is the latest of: the profile rows, last activity, support tickets, applications, campaigns, projects, project payments, social claims, the subscription, and the moment a payment period or grace period ended. Deleting a related row does not move it; the daily full sync covers that.

## Known gap: deleted accounts

Deleting an account removes the profile, and the tombstone keeps no name or phone (on purpose, DPDP). TCC therefore never hears of the deletion and will keep its old copy, so agents could still call someone who left. The fix belongs in TCC: a list of deleted IDs it can act on.

## Who is left out

Admins and staff, anyone without a valid Indian mobile number, and test accounts. To exclude another account (a store-review or demo login), add its profile id to `tcc_excluded_accounts`.

## Before connecting

Check the privacy policy covers sharing customer contact details with the calling partner (DPDP Act, 2023).

## 1.1 (2026-12-17, migration 203)

- `GET /api/tcc/v1/stats/daily?from=&to=`: counts per India day (sign-ups including since-deleted accounts, deletions, active users from `user_daily_activity`, Pro started / lapsed / renewed, rupees from paid `pro_orders`). Up to 400 days a call; every day present.
- Deleted accounts come back as stubs (`account_status: "deleted"`, id and dates, no name/phone/email) with `include_deleted=true`, merged into the same cursor; `customers/{id}` returns the stub too.
- `plan.started_at`: first paid order of the current Pro run. A run is a chain of 30-day passes each bought before the last ran out. `plan.cancelled_at`: when the last run ran out, for someone now on Free.
- `/meta`: `api_version` 1.1, `endpoints`, `fields`, `stats_since`. Not listed because Influnet doesn't record them: `pincode`, `acquisition_source`.
- `preferred_language`: the first of the customer's languages TCC supports (was: only the first one).
- Not available: refunds (`pro_orders` keeps no refund state, so revenue is paid orders); admin suspension (no such state, so `account_status` is `active` or `deleted`).
- Tests: `tests/unit/tcc-api.test.ts` (35), `tests/integration/tcc-api.test.ts` (14, on a local Supabase). A local Supabase from CLI 2.109 doesn't grant tables to `service_role`; run `grant all on all tables in schema public to service_role` on the local database first.
