# TCC Integration Audit — Influnet

Date: 2026-12-16
Repository: Influnet (`dev` branch)
Audited by: Claude Code (Phase 1 only; no code changed, nothing committed)

Read first: `TCC_API_BUILD.md`, `TCC_DATA_API_GUIDE.md`, `AGENTS.md`, `tcc-check.mjs`.

## 0. How this was checked

- Every row of the build file's field mapping was checked against the **migration files** in `supabase/migrations/` (001–201) and the code that reads or writes them. The migrations are the schema of record in this repo.
- **The live dev database was not checked.** The access token in `apps/web/.env.local` was rejected by the Management API (`401 Invalid access token`). I did not look for other credentials. So nothing below is confirmed against the live database, and I cannot say which migrations are applied there. Phase 2 needs either a working token or a read-only check by the owner.
- Next.js route docs (`node_modules/next/dist/docs/`) were not read. That is a Phase 2 step, as AGENTS.md requires.

## 1. Verdict

**Partly ready. Not yet buildable as written.** The build file gets the big decisions right: there is no soft delete, no "blocked" state, no pincode, `admin` is excluded, the next migration number 202 is free (last is 201), and `api_keys` does not exist yet. But several mappings are wrong or undefined, one fixture rule is incomplete, the phone lookup needs an index that does not exist, and the build and guide disagree on deleted customers.

Decisions needed from you are in section 6. Nothing else is blocked on them.

## 2. Things in the build file that are wrong or incomplete

Ranked by impact. "Build" means `TCC_API_BUILD.md`.

| # | Severity | Where in build | Problem | Evidence | Proposed fix |
|---|---|---|---|---|---|
| 1 | High | "Who is a customer" | Fixture exclusion lists only `@influnet-audit.test`. Other test accounts exist. | `apps/web/src/app/api/admin/users/route.ts:137` also excludes `@test.influnet.com`. `scripts/seed-test-accounts.mjs:73` creates a `qacreator` user. AGENTS.md says that fixture is load-bearing on staging. | Exclude both domains. Exclude the seeded fixture users by ID or username, not only by email. Confirm the list with you. |
| 2 | High | Build, "Lookup" (guide §2b) | "Add an index or normalised column" is vague. No phone index exists. | Migration 107 already defines `public.phone_key(text)` (last 10 digits). No index on `profiles.phone` or `business_profiles.contact_phone` was found. | Expression index on `phone_key(phone)` for both columns. The lookup must match `profiles.phone` **and** `business_profiles.contact_phone`, which the build does not say. |
| 3 | High | "Field mapping" → `phone`, `alt_phone` | Says "normalised to E.164 with the phone helpers". But `toE164India()` returns the input untouched when it cannot recognise the number. | `packages/core/src/phone.ts`: `toE164India` returns `phone.trim()` when not recognised. Migration 107 says stored numbers are mixed-format and duplicated (three staging accounts share one number). | Serializer must call `isValidIndianPhone()` first. Invalid → skip the record and count it in the handover. Never send the raw value. Duplicates: TCC keeps one per number; say so in the note. |
| 4 | High | Build "Deleted accounts" vs guide §4 and Phase 3 | Build says: leave deleted customers out and return 404. Guide says: return them with `account_status: "deleted"` and honour `include_deleted`. The build says it wins, so I used 404. | `hardDeleteAccount()` (`apps/web/src/lib/account-deletion.ts`) deletes the auth user, which cascades to `profiles`. No row remains, so the guide's deleted path cannot be built from profiles. | Keep 404 (the build's choice). Accept `include_deleted` and ignore it, and document that. Mark the guide's "deleted appear only with include_deleted" test as not applicable, with the reason. |
| 5 | Medium | Build, `updated_at` paragraph | "Check that each other table moves a timestamp on change" is right, but the build only names `support_tickets`. Three more tables don't reliably move. | See section 3. `campaigns` has `updated_at` but no `set_updated_at` trigger in any migration. `campaign_applications` and `project_payments` have no `updated_at`. `subscriptions` is fine (its RPC writes `updated_at`, `115:550-558`). | Compute `updated_at` as the greatest of all source timestamps (see section 3). Add a trigger or column only where needed. Any migration is a shared-DB change and needs your OK. |
| 6 | Medium | `onboarding.completed` | Build says creator = `influencer_profiles.onboarding_completed`. The guide defines it as "the app is useful to them". The column means something narrower. | `035`: set true when the user "finishes or dismisses" the wizard, so a dismissal counts. The admin route (`api/admin/users/[id]/route.ts:63`) uses `is_profile_complete OR onboarding_completed`. | Decide the definition (see section 6). Use the same OR rule as the admin route unless you say otherwise. |
| 7 | Medium | `onboarding.stage` | Stage names are listed, but no source is given for each stage. | Creator `profile_completed` → `influencer_profiles.is_profile_complete` (031). Creator `social_linked` → `social_account_claims` with `status='verified'` (058). Business `profile_completed` → no completeness flag found in a quick search of the migrations. | Add a per-stage source table (section 4). Confirm the business rule. |
| 8 | Medium | `onboarding.last_error` | Build says "a failed payment would count". Payments are per project, not onboarding. `project_payments` has no failure timestamp. | `059_project_payments.sql`: `status='failed'` exists, but only `created_at` and `paid_at` are stored. | Send `null` in v1 unless you want payment failures to show as onboarding errors. If you do, `at` = `created_at` and the note must say so. |
| 9 | Medium | `usage.primary_count` | Creator = "rows in `campaign_applications`". Business = "rows in `campaigns`". Both count withdrawn, declined, draft and removed rows. | `126`: status includes `withdrawn`, `declined`. `125`: status includes `draft`, `removed`. | Count non-withdrawn applications and non-draft, non-removed campaigns. Decide (section 6). |
| 10 | Medium | `plan`, `payment_due` | `plan` says "through the same rule as `current_tier()`". `current_tier()` defaults to `auth.uid()`, which is null in a service-role call, so the id must be passed explicitly. `payment_due` has no status mapping. The `plan` shape in the guide (`name`, `started_at`, `renews_at`, `monthly_value`) is not mapped. | `115`: `current_tier(p_user UUID DEFAULT auth.uid())`. `subscriptions.status` values are Razorpay's (`created`, `authenticated`, `active`, `pending`, `halted`, `cancelled`, `completed`). `monthly_value` has no per-subscription source: the price lives in `billing_settings.pro_price_paise` (`115:73`), in paise. | Pass `p_user` explicitly. Map status: `upcoming` = active/authenticated with a future `current_period_end`; `overdue` = pending/halted, or `grace_until` passed; `expired` = cancelled/completed. Convert paise to rupees. Note that `monthly_value` is the current list price, not what the customer paid. |
| 11 | Medium | Build field table, business `phone`/`alt_phone` | Not clear which number is which for businesses. | `business_profiles.contact_phone` (`141`) is a second number, not a fallback. | `phone` = `profiles.phone`, else `contact_phone`. `alt_phone` = `contact_phone` only if it differs from `phone`. Otherwise `null`. |
| 12 | Low | Build field table, `app_version`, `platform` | "Latest row in `user_daily_activity` or `push_devices`" leaves the rule open. Platform values differ between the two tables. | `user_daily_activity.platform`: web, ios, android, unknown (`152`). `push_devices.platform`: ios, android, unknown (`156`). TCC accepts android, ios, web only. | Take the row with the greatest `last_seen_at` from `user_daily_activity`. Map `unknown` to `null`. Use `push_devices` only as a fallback. |
| 13 | Low | `usage.last_action_at`, `plan.*` | Not in the build's mapping table, though the guide's example has them. | See section 3. | Add them. `last_action_at` = max `user_daily_activity.last_seen_at`. |
| 14 | Low | `open_tickets` | `sla_breached: false` is right (no SLA field exists). The ticket `subject` is user-written text and may contain personal data. | `098`: no SLA column. | Keep `subject` (the guide requires it). Mention in the handover that it is user-written. |
| 15 | Low | `usage.secondary_count` and projects | "not deleted" is not enough. Two soft-delete columns exist. | `092` adds `campaign_projects.deleted_at`. `103` adds `manually_deleted_at`. | Filter on both being null. |
| 16 | Low | `name` for creators | Fallback is fine, but the build doesn't say which column is the fallback for creators with no name. | `profiles.name` is nullable (`001`). | No name → `username` (creators) per the build's fallback chain. Confirm that `influencer_profiles.username` (`017`) is the field. |
| 17 | Info | `generate-openapi.mjs` | The build's instruction is correct. | `scripts/generate-openapi.mjs:111-128`: any route with no `withAuth`/`withAdmin`/webhook marker is classed `public`. | Add a `withTccKey` branch and an API-key security scheme. |
| 18 | Info | Rate limit | Build says `enforceRateLimit` keyed on key prefix, 120/min. That works, but the store is per-replica unless Upstash is configured. | `apps/web/src/lib/rate-limit.ts:37-48`: falls back to an in-process `Map`. | Confirm Upstash is set in each environment. Otherwise the real limit is 120 × replicas. |

### Notes on `tcc-check.mjs`

Not wrong, but worth fixing before it is relied on:

- `updated_at` ordering uses string comparison (line 188). That is only correct if every timestamp is UTC with `Z`. Build already asks for UTC. Keep it that way.
- The small-page check (section 7) compares only the first 10 pages. It does not prove the whole list.
- The report says "contains no customer data". It includes raw `state`, `preferred_language`, `onboarding.stage` and `account_status` values (lines 109, 110, 116, 106). These are not personal, but the claim should say "no personal data".
- The deleted-customer checks cannot run on Influnet (no deleted rows). Expected, not a failure.

## 3. Customer data map (field-by-field)

Status: ✅ exists and reliable · 🟡 derivable, or needs a decision · ❌ missing

| TCC field | Status | Source (table.column, migration) | Notes |
|---|---|---|---|
| id | ✅ | `profiles.id` uuid (001) | String. Stable. |
| app | ✅ | constant `influnet` | |
| name | ✅ | `profiles.name` (001); business: `business_profiles.contact_name` (141) | Fallback chain per build. |
| phone | 🟡 | `profiles.phone` text (001); business: `business_profiles.contact_phone` (141) | Format not guaranteed (107). Validate and convert in the serializer. Duplicates exist. |
| alt_phone | 🟡 | business `contact_phone` only (141) | Creators: ❌ none. See build fix #11. |
| email | ✅ | `profiles.email` NOT NULL (001) | Email is in the guide's list of allowed fields. |
| business_name | ✅ | `business_profiles.company_name` (001) | `null` for creators. |
| customer_type | ✅ | `profiles.role` enum: `business_owner`, `influencer`, `admin` (001) | `influencer` → `Influencer`, `business_owner` → `Business owner`. `admin` never sent. |
| city | ✅ | `influencer_profiles.city` (014), `business_profiles.city` (011) | Role table. |
| state | ✅ | `influencer_profiles.state` (014), `business_profiles.state` (011) | Send only if in `INDIAN_STATES` (`packages/core/src/constants.ts:44`). That list has 34 names. `Andaman and Nicobar Islands`, `Dadra and Nagar Haveli and Daman and Diu` and `Lakshadweep` are not in it, so signup cannot produce them. |
| pincode | ❌ | none | Send `null`. `profiles.location` is free text. Never send `business_profiles.registered_address` (011). |
| preferred_language | 🟡 | `influencer_profiles.languages` JSONB (014) | Full names from `LANGUAGES` (`packages/core/src/constants.ts:22`), which match TCC's list. Business: ❌. Content languages, as the build says. |
| registered_at | ✅ | `profiles.created_at` (001) | |
| last_active_at | 🟡 | `profiles.last_active_at` (142, rewritten 152) | Written by a SQL function, throttled to 30 min, so accurate to about 30 min. Not written by a row trigger. |
| app_version | 🟡 | `user_daily_activity.app_version` (152); `push_devices.app_version` (156) | Latest row per the rule in build fix #12. |
| platform | 🟡 | `user_daily_activity.platform` (152); `push_devices.platform` (156) | `unknown` → `null`. |
| acquisition_source | ❌ | none | No UTM, referral or source column exists anywhere in the migrations. Send `null`. |
| onboarding.stage | 🟡 | See section 4 | Per-stage sources. |
| onboarding.completed | 🟡 | `influencer_profiles.onboarding_completed` (035), `is_profile_complete` (031); business: `business_profiles.approval_status` (010) | Definition needs a decision. See build fix #6. |
| onboarding.last_error | 🟡 | `project_payments` status `failed` (059) | Not onboarding. See build fix #8. Recommend `null` in v1. |
| usage.primary_count | 🟡 | creator: `campaign_applications` (126); business: `campaigns` (125) | Filter out withdrawn/declined/draft/removed. See build fix #9. |
| usage.secondary_count | ✅ | `campaign_projects` (006) with `status='completed'`, `owner_user_id` or `counterparty_user_id` = customer, `deleted_at` and `manually_deleted_at` null (092, 103) | `cancelled` is a separate status (see `200`). |
| usage.last_action_at | 🟡 | max `user_daily_activity.last_seen_at` | Day-level granularity per platform. |
| plan.name | ✅ | from `subscriptions.tier` (115, `plan_tier` = `free`, `pro`) | Creators only. Business: `Free`. |
| plan.is_paid | ✅ | `current_tier(customer_id) = 'pro'` | Must pass the id explicitly. |
| plan.started_at | ❌ | none reliable | `subscriptions.created_at` is the row's creation, not the first paid start. Send `null`. |
| plan.renews_at | 🟡 | `subscriptions.current_period_end` (115) | Only for active subscriptions. |
| plan.monthly_value | 🟡 | `billing_settings.pro_price_paise` (115) | Current list price, not the price paid. Paise → rupees. |
| payment_due | 🟡 | `subscriptions.current_period_end`, `status`, `grace_until`, `cancel_at_period_end` (115) | Mapping in build fix #10. Null if the price cannot be read. |
| open_tickets | ✅ | `support_tickets` (098), `status IN ('open','pending')`, `user_id` = customer, newest first, max 5 | `sla_breached` always `false`. Ticket `context` is never sent. |
| account_status | ✅ | derived: `active` for every existing profile | `blocked` ❌: no suspended or banned state exists in any migration. |
| updated_at | 🟡 | see section 3a | |
| deleted_at | ✅ | always `null` for listed records | Hard delete. Deleted customers are not listed (build fix #4). |

### 3a. `updated_at` sources

| Source | Moves on change? | Evidence |
|---|---|---|
| `profiles` | ✅ trigger | `001:73-74`. Also moves when `last_active_at` is written (up to every 30 min per active user). |
| `business_profiles`, `influencer_profiles` | ✅ trigger | `001:78-84`. |
| `campaign_projects` | ✅ trigger | `006:28-29`. |
| `subscriptions` | ✅ in RPC | `115:550-558` writes `updated_at` explicitly. |
| `campaigns` | ❌ no trigger found | `125` has the column; the only triggers on the table are `131` and `191`. Check each write path in Phase 2. |
| `campaign_applications` | ❌ no `updated_at` | Use `greatest(created_at, resolved_at)`. Status changes that skip `resolved_at` would be missed. |
| `support_tickets` | ❌ no `updated_at` | Build says add a column and trigger. `resolved_at` is set for resolved/closed (admin route `:162`), but open ↔ pending changes set nothing. Needs a migration. |
| `project_payments` | ❌ no `updated_at` | `paid_at` only. |
| `user_daily_activity`, `push_devices` | `last_seen_at` | Activity, not customer edits. |

## 4. Onboarding stages — proposed sources

| Stage (build order) | Creator (`influencer`) | Business (`business_owner`) |
|---|---|---|
| `registered` | `profiles` row exists | same |
| `profile_completed` | `influencer_profiles.is_profile_complete` (031) | **not found.** Needs a rule. |
| `social_linked` | a `social_account_claims` row with `status='verified'` (058) | **not applicable**, or use `business_profiles.approval_status='approved'`. Needs a decision. |
| `first_campaign` | at least one `campaign_applications` row, not withdrawn | at least one `campaigns` row, not draft or removed |
| `first_collaboration` | at least one `campaign_projects` row, `status='completed'`, as either party | same |

Stages are ordered. The stage reached is the furthest one that is true, which is how the guide defines it.

## 5. Gaps and risks

- **No live-data check.** See section 0. Migration state on the dev database is unknown. Memory notes say the dev database was unreachable on 2026-12-05; this is consistent with the token failure.
- **Phone data quality.** Duplicates and mixed formats exist (107). Expect some customers to be skipped or to share a number. Agree with TCC how to handle shared numbers.
- **Deleted accounts.** TCC will keep an old copy of anyone who deletes their account. The build's handover note covers this. The fix belongs in TCC.
- **Account blocking.** No way to block a user exists, so TCC cannot be told to stop calling someone who was banned. Not a current gap, but worth noting.
- **Rate limit.** Per-replica without Upstash (build fix #18).
- **Route layer.** `apps/web/src/proxy.ts` handles requests before routes. Phase 2 must confirm it does not redirect or add auth to `/api/tcc/*`. No explicit CORS configuration was found in the Next config or `proxy.ts`. Phase 2 should confirm it stays off.
- **Existing machine-to-machine access.** Cron routes use `cronAuthorized()` (`lib/cron-auth.ts`). Webhooks (Razorpay, Stream, Resend) verify signatures. There is no API-key concept, so `api_keys` is new and does not collide with anything.
- **Performance.** `profiles` has no index on `updated_at`. The `updated_at` paging needs one (guide §2c). Adding it is a migration.

## 6. Decisions needed from you before Phase 2

1. **Fixtures.** Exclude `@influnet-audit.test` and `@test.influnet.com`, and the seeded `qacreator` account? (build fix #1)
2. **Deleted customers.** Keep 404 as the build says, and accept `include_deleted` but ignore it? (build fix #4)
3. **Creator `onboarding.completed`.** Use `is_profile_complete OR onboarding_completed` (what the admin screen uses)? Or something stricter?
4. **Business `profile_completed` and `social_linked`.** What counts as done for a business?
5. **`onboarding.last_error`.** Send `null` in v1, or include failed project payments?
6. **Usage counts.** Exclude withdrawn, declined, draft and removed, as proposed?
7. **Migrations.** Three migrations are proposed, all on the shared dev database, so each needs your OK:
   - `api_keys` table (migration 202, no existing use of that number).
   - Expression indexes on `phone_key(profiles.phone)` and `phone_key(business_profiles.contact_phone)`, plus an `updated_at` index for paging.
   - `support_tickets.updated_at` column and trigger. Optionally `campaigns` trigger, if the write paths don't set `updated_at` themselves.
   - A `customer_records` SQL function for keyset paging, service-role only.
8. **Live database.** Can you provide a working Management API token, or run a read-only schema check on dev and send the output? Phase 2 should not start on the migration-file view alone.

## 7. Proposed Phase 2 plan (after your go-ahead)

- **Files to add:** `apps/web/src/app/api/tcc/v1/meta/route.ts`, `customers/route.ts`, `customers/[id]/route.ts`, `customers/lookup/route.ts`; `apps/web/src/lib/tcc/` (key check `withTccKey`, serializer, paging cursor); `scripts/tcc-create-key.mjs` and `scripts/tcc-revoke-key.mjs`; tests under `apps/web/tests/`.
- **Files to change:** `scripts/generate-openapi.mjs` (recognise `withTccKey`); `docs/api/openapi.json` (regenerate, do not hand-edit); `docs/api/openapi.overrides.json` if the response shapes need documenting.
- **Migrations:** the four listed in section 6, item 7. Next free number is 202.
- **Where it runs:** the existing Next.js app on Azure Container Apps, in each environment.
- **Estimated effort:** 2–3 focused sessions, most of it in the serializer and its tests, because most of the risk is in the field rules above.

The report above is the Phase 1 state. What changed when it was built is in section 8.

## 8. Re-check and decisions (2026-12-16, Phase 2)

All 202 migrations were then applied to a fresh local Supabase database, so the schema is now checked against a real database, not only the files.

**Corrections to this report:**

- `current_tier()` can only be executed by its owner, so calling it from the API with the service role would fail. The new `SECURITY DEFINER` function calls it instead. (Section 2 #10 was wrong about this.)
- `project_payments` does have `failure_reason`. (Section 2 #8.)
- Businesses do have social handles (`instagram_handle`, `facebook_handle`, `linkedin_handle`), so `social_linked` applies to them. (Section 4.)
- One more error in the build file: "first 12 characters of the key" is `influnet_liv` for **every** key, so all keys would look alike and share one rate limit. The prefix is now `influnet_live_` plus 8 characters.

**Decisions taken** (the founder asked for the work to be finished without stopping; change any of these if wrong):

| Question | Taken |
|---|---|
| Fixtures | Excluded `@influnet-audit.test`, `@test.influnet.com`, the two `qa.*@influnet.io` seeds, usernames `qacreator`/`qabusiness`, and anything in the new `tcc_excluded_accounts` table |
| Deleted customers | 404. `include_deleted` is accepted and changes nothing |
| `onboarding.completed` | Creator: `onboarding_completed OR is_profile_complete`. Business: approved |
| Business `profile_completed` | Has a company name and a city or state |
| `social_linked` | Any social handle saved, or a verified ownership claim |
| `onboarding.last_error` | The latest failed project payment that was not paid afterwards, with a generic message |
| Usage counts | Withdrawn applications and draft or removed campaigns are not counted |
| Migrations | One file, `202_tcc_data_api.sql` |
