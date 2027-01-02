# Runbook

One page. Symptom on the left, first move on the right. Written to be read at
2am by someone who is tired and not at their best — which is usually you.

**Before anything else:** if a user reported it, get the `ref:` from their
screenshot. Every error surfaces one. Searching Sentry and the container logs
for that string turns "something is broken" into a stack trace in about
fifteen seconds.

---

## The three screens, in the order to open them

| # | Screen | Answers |
|---|---|---|
| 1 | `/dashboard/admin/health` | Is the database reachable? Which migrations are applied? Which integrations are configured? |
| 2 | `/dashboard/admin/vendors` | Is a third party out of the request path — and is that because *you* switched it off, or because the app gave up on it? |
| 3 | Sentry | What actually threw, and since which release. |

If all three are clean, the problem is almost certainly not the app — check
Azure ingress and DNS.

---

## Alerts: what each one means

Azure watches the live app and writes to the people and the Teams channel in its
contact groups (`influnet-live-critical`, `influnet-live-warning`). The rules are
made by `scripts/setup-azure-alerts.sh`; change them there, not in the portal.
**Switched on for live on 2026-12-30** (the two failed-request rules,
`live-provider-refused` and `live-still-failing`), to the Teams channel only. `live-memory-high`
and `live-server-crashed` followed on 2026-12-31. The
every-minute check was not yet released: run the script with `--with-watchdog`
only after it is.

| Alert | It means | First move |
|---|---|---|
| `live-5xx-critical` | 20 or more requests failed in 5 minutes | `/dashboard/admin/vendors`, then Sentry. A deploy just before it? Roll back. |
| `live-5xx-warning` | 10 or more | The same, less urgent. Often clears by itself. |
| `live-provider-refused` | An outside service is refusing us; the message says which | Apify: is the credit used up? The app has already moved to the backup account, and signup stops when that one is empty too. |
| `live-still-failing` | Errors have gone on for 15 minutes. **Repeats every 15 minutes** | You are still in the incident above. |
| `live-memory-high` | The server went over 450 MB in the last 15 minutes; it dies at about 620 MB | Restarting the revision buys half a day. Then look for a leak: what changed in the last release? |
| `live-server-crashed` | The server process ended by itself and was started again | Look for `FATAL ERROR` in the container logs just before it |
| `live-watchdog-critical`, `-warning` | The every-minute check found something; the message says what | See the next table. |
| `live-watchdog-silent` | The every-minute check has stopped | Is the site up? Then look for `[watchdog]` in the container logs. |

**To silence one while you work on it:** Azure Portal → Monitor → Alerts → Alert
rules → tick the rule → Disable. Turn it back on afterwards.

### What the every-minute check looks for

The app checks these itself (`lib/watchdog`, migration 252) and writes one line
per problem. All limits are in `lib/watchdog/judge.ts`.

| Name in the log | Limit | First move |
|---|---|---|
| `login_down` | 3 failed checks in a row | status.supabase.com |
| `phone_codes_refused` | 3 people in 15 minutes | 2Factor: balance, then template name |
| `phone_codes_not_arriving` | Off until set | Ask for a code yourself. A phone call instead of an SMS means the template name is wrong |
| `signups_stuck` | Off until set | Sign up yourself on a test phone |
| `signups_stopped` | None in 6 hours when 6 or more are usual | The same |
| `instagram_credit_low` / `_out` | Under 3 days on the main Apify account / under 1 day on every account | Raise the spending limit in Apify |
| `email_failing` | 5 failed, and over half, in 30 minutes | Resend dashboard |
| `email_daily_limit` | The limit in Admin → Emails is reached | Raise it if the Resend plan allows |
| `database_filling` / `database_full` | 80% / 95% of the space typed in for Supabase on System health | A bigger Supabase plan, or clear old data. A full free database refuses every write |
| `database_busy` | 80% of the connections the database allows | Supabase → Reports → Database: what is holding them? |
| `database_memory_low` / `database_memory_out` | Under 20% of memory free, or more pushed to disk than fits in memory / under 10% free | Supabase → Reports → Database. Restart if the app is stuck, then choose a bigger size. This froze live on 2 January 2027 |
| `sentry_watch_failing` | The app has not been able to read Sentry for an hour, so bug cards have stopped | Look for `[watchdog] could not read Sentry` in the logs: usually a revoked token, or a wrong `SENTRY_ORG` or `SENTRY_PROJECT` |
| `job_…`, `jobs_unknown` | A scheduled job is late, failing or blocked | The admin health page says why. Needs `job_health()` from the scheduled-jobs migration; until then the log says the check is not available |
| `payment_webhook_missed` | Any | Check the webhook in Razorpay. Pro payments have no second way in |

Each problem also gets its own Teams card from the app (`lib/watchdog/problem-cards.ts`):
one when it starts, saying what is wrong and what to do first, and one when it has
been gone for ten minutes. Azure's message for the same problem names only the rule;
it is the backup if the card cannot be sent.

**Two checks are off** because the right limit depends on how many people
normally finish signing up. Read that from the live database:

```sql
SELECT count(*) AS confirmed,
       count(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM profiles p WHERE normalize_indian_phone(p.phone) = s.phone_e164)) AS got_account
FROM (SELECT DISTINCT phone_e164 FROM phone_otp_sessions
       WHERE purpose = 'signup' AND verified_at > now() - interval '30 days'
         AND (verified_at AT TIME ZONE 'Asia/Kolkata')::date <> '2026-12-28') s;
```

If a share `p` finish, pick the smallest N where `(1 - p)^N` is under 0.001: 6 when
70% finish, 10 when half do. Then switch it on, with no release:

```sql
UPDATE watchdog_state SET stuck_signups_limit = 6 WHERE id;
```

`unused_codes_limit` works the same way, from the share of sent codes that get used.

### Rehearsing it (dev only)

Contacts, monthly: Azure Portal → Monitor → Alerts → Action groups → the group →
Test. Every person and the Teams channel must get it.

A real fake outage, on `influnet-dev`:

1. Note the running version: `az containerapp show -g influnet-rg -n influnet-dev --query properties.latestRevisionName -o tsv`
2. Put a wrong value in both `APIFY_TOKEN` and `APIFY_TOKEN_BACKUP`. Refused keys cost nothing.
   (Dev and live use the **same two Apify accounts**, so a real lookup on dev spends live's credit.)
3. Ask `/api/auth/social-preview?platform=instagram&handle=<made-up name>` 6 times a minute for 5 minutes, with several names.
4. Put it back: `az containerapp revision copy -g influnet-rg -n influnet-dev --from-revision <the version from step 1>`

Measured on 2026-12-30, from the first failure: provider refused 1 minute, 5xx
warning 4½ minutes, 5xx critical 5½ minutes, still failing 6 minutes.

---

## Bug cards in Teams

Every ten minutes the live app reads Sentry and posts a card to the alerts
channel for a bug that is new, that came back after being fixed, or that is
suddenly happening far more (20 or more in an hour and 5 times its usual hour,
or Sentry itself calls it escalating). At most 5 cards an hour, then one "and N
more". What was already open on the first run is not posted.

It needs, as settings on the live app: `SENTRY_API_TOKEN` (a Sentry *user* token
with `event:read` only), `SENTRY_ORG`, `SENTRY_PROJECT` and
`TEAMS_ALERTS_WEBHOOK_URL` (a secret). Without them it logs what is missing and
does nothing. The webhook comes from the Teams channel: Workflows, "post to a
channel when a webhook request is received".

A card carries the kind of error, the source file or page, counts and a link. The
message itself appears only when it is a wording our software wrote in full
(`FIXED_WORDINGS` in `lib/watchdog/sentry-watch.ts`), because a name in an error
message cannot be recognised. Scripts injected by the Instagram and Facebook
in-app browsers, and the bare "Script error.", never make a card (`isNoise`).

## Symptom → first move

| Symptom | First move |
|---|---|
| **Every path returns a bare 500** (no content-type, no server header) | A `NEXT_PUBLIC_*` runtime env var is missing and `instrumentation.ts` threw at boot. Check the container's env vars — *runtime*, not just build args. This reads exactly like a wrong port and never is. |
| **Site completely down** | UptimeRobot alert → Azure Portal → Container App → Revisions. Did a deploy just land? Roll back to the previous revision; that is one click and faster than diagnosing. |
| **Payments failing** | `/dashboard/admin/vendors`. If the Razorpay breaker is open, it will retry on its own in 15s. If the *switch* is off, someone turned it off. If both look fine, check the webhook secret — an unsigned webhook opens no gate, silently. |
| **A project is stuck and won't advance** | The stage machine has three exits, not one. `ALLOWED_TRANSITIONS` in `packages/core` is the source of truth — `advance` is refused on `final_payment` (needs `confirm_completion`) and `revisions` goes *back* to `sent_for_review`. Also check both parties have signed off. |
| **A gate is open that shouldn't be** | Check the checklist actually has rows. An empty `project_stage_items` on a stage that should have items is the vacuous-gate bug — `stage-items-gate.ts` fails closed on it now, but confirm the rows exist. |
| **Emails not arriving** | Three switches, in order: `notify_emails` (product), `vendor_resend` (operational), `RESEND_API_KEY` (configured at all). `/dashboard/admin/health` shows the third, `/dashboard/admin/vendors` the second. Then check Resend's own dashboard for a bounce or a domain-reputation block. |
| **OTP arrives as a phone call, not an SMS** | The 2Factor template name is wrong on that environment's edge function. It returns `Success` and bills a credit either way. Set `TWOFACTOR_TEMPLATE` and redeploy the function. |
| **Instagram data is stale or missing** | Expected when Apify is off or its breaker is open — profiles fall back to cached snapshots by design. `/dashboard/admin/vendors` confirms which. Not an outage. |
| **A feature "isn't deployed"** | Check `/dashboard/admin/health` for the migration first. Nine times out of ten the code shipped and the schema didn't. |
| **Chat not working** | Stream, not Postgres. A database incident does not cause this and vice versa. Check the Stream status page and `vendor_stream`. |
| **Signup succeeding for addresses that don't exist** | Email confirmation is off in Supabase Auth. This is a toggle, not a bug. |
| **Everything is slow, nothing is erroring** | A vendor is hanging rather than failing. `/dashboard/admin/vendors` for breaker state; App Insights for which endpoint. Every outbound call has a deadline now, so this should be self-limiting — if it isn't, something added a `fetch` without one. |

---

## A daily job or a broadcast is not going out

Admin → System health → **Scheduled jobs** says why in words. `blocked` with "address
not set": press **Connect timer**. `blocked` over the people limit: check who is
due before raising `scheduled_jobs.max_people`. To stop one job, switch it Off.
Details: [ADMIN_CRM.md](ADMIN_CRM.md), section 4.

## Break-glass: taking a vendor out of the request path

No deploy needed. Run in the Supabase SQL editor **for that environment's
project** — takes effect within ~45 seconds:

```sql
insert into public.feature_flags (key, enabled, description)
values ('vendor_apify', false, 'timing out — disabled 02:10 IST')
on conflict (key) do update
  set enabled = excluded.enabled, description = excluded.description;
```

Valid keys: `vendor_apify`, `vendor_hikerapi`, `vendor_razorpay`,
`vendor_stream`, `vendor_resend`, `vendor_expo_push`. Set `enabled = true` to
restore. `/dashboard/admin/vendors` copies the right statement for you.

The product switches work the same way: `phone_otp`, `notify_emails`,
`subscriptions`, `ownership_gate`.

---

## Rolling back

Azure Portal → Container App → Revisions → activate the previous one. Traffic
moves in under a minute.

**A rollback does not undo a migration.** Migrations here are additive, so the
previous revision keeps working against the newer schema — that is the whole
reason the migrate job runs before the deploy job. If you ever need to undo a
migration, that is a deliberate, hand-written down-migration, not a rollback.

---

## Releasing to staging, with a way back

Staging is what customers use, and merging also updates the live app for everyone.

"Everyone" means phones whose app version matches `app.json`: `ios.version` for iPhone, `version` for
Android. After a new store build goes live, set the matching one on `dev` the same day, or phones that
install it receive no updates (this happened to iPhone 1.0.3 on 2026-12-28).

1. **Before:** dev is green, `tests/e2e/phone-app-flow.mjs` and `tests/e2e/phone-app-keyboard.mjs`
   pass, and the live dev site has been opened. Write down what staging runs now and tag it:
   `git tag -a before-YYYY-MM-DD <sha of origin/staging>`, the container's image, and
   the newest production update group (`eas update:list --branch production`).
2. **Release:** merge the dev → staging pull request. It needs an approval from
   someone other than its author.
3. **After:** the staging smoke test, the phone sign-in, `/api/health`, and the
   container's errors, for at least 30 minutes.

If something is badly wrong, use the smallest of these that stops it:

| What broke | Way back | Takes |
|---|---|---|
| The website on phones only | `phone_website` off (Admin → Vendors has the SQL) | 45 s |
| The website | `az containerapp update -n influnet-staging -g influnet-rg --image influnetregistry.azurecr.io/influnet-web:<old sha>` | 2 min |
| The app | in `apps/mobile`: `npx eas-cli update:rollback <newest group id> --non-interactive -m "why"` | next time the app opens |

Then revert the commit on `dev`, or the next release brings the problem back.

Add every release to [RELEASES.md](RELEASES.md). A risky change ships behind a switch in
`feature_flags`; a small fix ships without one, because the tag and the old image are enough.

---

## Which database am I even looking at?

`dev` and `staging` have **separate Supabase projects**. A row missing in one
proves nothing about the other. `/dashboard/admin/health` prints the project
ref of whatever the deployment is actually pointed at — trust that over
memory.

"Production" currently points at the staging project. Until HANDOVER P0.1/P0.2
are done, treat the word as a name, not a place.

---

## Before you run anything destructive

Say out loud which project you are connected to, and check it against the
health screen. This project has an incident on record from exactly this
mistake.

---

## Escalation — when it is not the app

| Vendor | Status page |
|---|---|
| Supabase | status.supabase.com |
| Azure | status.azure.com |
| Stream | status.getstream.io |
| Razorpay | status.razorpay.com |
| Resend | status.resend.com |

---

## After it is over

Add a line to [INCIDENTS.md](INCIDENTS.md). One line. It takes thirty seconds
and in a year it is worth more than any tool on this page.

---

## The destructive-operation rule

Before any purge, truncate, bulk delete, or `supabase db reset`:

1. **Say the project ref out loud** and check it against
   `/dashboard/admin/health` on the deployment you think you are targeting.
2. `dev` and `staging` are different projects with similar-looking data. The
   fixture `qacreator` on staging is load-bearing for deploy smoke tests —
   never purge it.
3. If the operation is irreversible and the target is not dev, write down what
   you expect to happen first. If you cannot state the expected row counts,
   you do not understand the operation well enough to run it.

This project has an incident on record from exactly this mistake, which is why
it is a rule and not a suggestion.
