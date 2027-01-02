# Working in this repo

Traps that have cost real time here. Read before changing API routes, migrations
or the stage machine.

Going live, or handing this to someone else?
**[docs/operations/HANDOVER.md](docs/operations/HANDOVER.md)** is the sign-off doc:
what still blocks real users, how to run it month-to-month, and what a new owner
needs before they can ship without you.

## "Anything I need to look into?"

When the owner asks this, open **[docs/READ_LATER.md](docs/READ_LATER.md)** and list
its open rows in plain words. Add a row when they say to keep something for later;
move it to Done when they say they have read it.

## Response envelopes differ per route

There is no shared envelope. `/api/discover` returns `{results}`,
`/api/collabs` returns `{collabs}`, `/api/blocks` returns `{blocks}`,
`/api/projects/[id]/stage-items` returns `{items}`, `/api/conversations`
returns `{conversation}` (POST) / `{conversations, projects}` (GET), and
`/api/notifications` returns a **bare array**, not an envelope.

**Read the route before consuming it.** Guessing with `body.data ?? body.results ?? []`
silently yields an empty array, and empty arrays make tests pass and dashboards
render blank. This produced two false findings in the 2026-08-08 audit before
anyone noticed the shapes didn't match.

**Every route is in [`docs/api/openapi.json`](docs/api/README.md)** (Swagger UI
at `docs/api/index.html`) with its access rule and rate limits. After adding,
removing or re-securing a route, run `node scripts/generate-openapi.mjs` and
commit the output — `tests/unit/openapi-coverage.test.ts` fails otherwise.
Document a response shape in `docs/api/openapi.overrides.json` rather than
leaving a client to guess it.

## Table names are not the obvious ones

- Projects are **`campaign_projects`**, not `projects`. Its `id` is a **bigint**,
  not a uuid.
- There is no `collaborations` table and no `influencer_id` column.
- Stage rows: `project_stage_items` (the checklist), `project_stage_entries`
  (posted updates). Different things.
- `public.connections` exists and is **dead** — built in migration 029 for
  counters nothing ever wrote. Use `get_collaboration_stats()` (113) instead.

## Column-level grants fail the whole query

`authenticated` has **no table-level SELECT** on `profiles` or
`business_profiles` — only a column allow-list. Naming one ungranted column in
a query made with the caller's JWT does not return null for it: PostgREST fails
the **entire statement** with 42501.

That has shipped three ways: `withAuth` selecting `profiles.is_super_admin`
403'd every API call for every user; `/api/profile/viewers` selecting
`business_profiles.logo_url` rendered every viewer nameless; `/api/home`
selecting `business_profiles.username` blanked every brand's Home card. Unit
tests mock the database, so none of them noticed.

Read your own business row through `get_own_business_profile()`; read other
businesses' display fields through `lib/business-cards.ts`; read anything else
through a service-role client after an explicit authorisation check.
`tests/unit/column-grants.test.ts` scans for violations — keep its grant list
in step with migrations. To prove a query works, run it as a real persona's
JWT, not the service key.

## `NEXT_PUBLIC_*` is frozen at build time

It is inlined into the JavaScript bundle. Changing it in a dashboard or a
database does nothing until the next build — and that applies to the *server*
read too, not just the browser.

If a value must be changeable at runtime, serve it from an endpoint.
`/api/auth/config` already does this for the phone-OTP flag, and the comment
there explains why. Mobile AND web signup read it at runtime, and the server gate
(`phoneOtpEnabled()` → `flag('phone_otp')`) reads the same `feature_flags` row, so
one dashboard toggle reaches every client. The flag is cached per replica for 45s,
so right after a flip two replicas can briefly disagree.

**Inlining is static, so a container still needs the real env var.** Next
replaces the literal text `process.env.NEXT_PUBLIC_FOO`. It cannot replace a
computed lookup — and `describeEnv()` in `apps/web/src/lib/env.ts` checks
required vars with `process.env[k]`, which is exactly that. So the boot check
reads the *real* process environment.

The Dockerfile's `ENV NEXT_PUBLIC_*` lines are in the **builder** stage; the
`runner` stage starts `FROM base` again and does not inherit them. A deploy
that passes these as build args only therefore boots a container with them
genuinely absent, `instrumentation.ts` throws in `register()` before the
server accepts a request, and Azure's ingress answers every path — including
nonexistent ones — with a bare 500 carrying only a `date` header. It reads
like a wrong port or a bad image; it is a missing variable.

**Every container deploy must set `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY` as runtime env vars *as well as* build args.**
The duplication is not redundant: the build arg is what the browser bundle
gets, the runtime var is what the server reads. `deploy-dev.yml` does this and
explains it. Staging only works because `az containerapp update
--set-env-vars` is additive, so values set by hand there long ago have
outlived every deploy since — nothing in its workflow guarantees them.
Cost a full afternoon on 2026-08-12.

**Secrets are scoped by GitHub Environment, not by name prefix.** `dev`,
`staging` and `production` are real GitHub Environments (Settings →
Environments), each restricted so only its own branch can deploy into it. All
three hold identically-named values — `SUPABASE_URL` / `SUPABASE_ANON_KEY` /
`STREAM_API_KEY` as environment *variables*, `SUPABASE_SERVICE_ROLE_KEY` /
`STREAM_API_SECRET` as environment *secrets* — and a job picks the right ones
by declaring `environment: dev|staging|production`, which is what shadows a
repo-level secret of the same name. There is no `DEV_` or `STAGING_` prefix to
get wrong. The one deliberate exception is `SUPABASE_DB_PASSWORD`, still read
from the old `SUPABASE_DEV_DB_PASSWORD` / `SUPABASE_STAGING_DB_PASSWORD` repo
secrets — GitHub secrets are write-only forever, so migrating a value nobody
can read back out requires re-entering it, and that one wasn't worth the ask.
Populate a new environment with `scripts/setup-environment-secrets.sh`.

## Fail-open defaults: know which case you are in

Several places degrade gracefully when "the migration might not be applied".
That reasoning is **correct for a missing table** and **wrong for zero rows**,
and the two are easy to conflate.

This exact confusion caused the worst bug found in the 2026-08-08 audit: the
stage checklist was seeded lazily, so a project nobody had opened had no rows,
`blockingItems([])` returned `[]`, and every gate — including both payment
gates — stood open. `apps/web/src/lib/stage-items-gate.ts` shows how to
distinguish the two: `null` means unreadable (degrade), `[]` on a stage that
should have items means broken (fail closed).

The database has been fully current since 2026-08-08, so any remaining
fail-open default is guarding a state that no longer exists. Decide each one
deliberately.

## The mobile app reuses data without asking the server

`apps/mobile/lib/fetch-cache.ts` holds a freshness time per `cacheKey`. Inside it,
returning to a screen sends no request. Any write through the API client, and any
live update, marks everything out of date at once.

- A new `cacheKey` is always refetched until you give it a time there.
- Never give payments, project stages or verification a time.
- A change that does not go through `lib/api.ts` (chat goes straight to Stream) must
  call `markFetchStale(key)` itself, or the screen shows old data.
- Two screens may share a `cacheKey` only if they ask the same question.

## On a phone, the website IS the mobile app

`apps/web/src/proxy.ts` sends phones from `/dashboard/*`, `/login` and `/signup`
to `/m`, which is `apps/mobile` exported for the browser
(`scripts/build-web-app.mjs`, inside the Docker image). Computers and tablets keep
the dashboard. So a dashboard change is not seen on phones: change the app screen.

- A browser version of a module is `lib/<name>.web.ts`, with the **same extension**
  as the original or Metro takes the original. More in `apps/mobile/web/README.md`.
- A new dashboard page that people get links to needs a line in `appPath()`
  (`apps/web/src/lib/phone-app.ts`), or phones open the desktop page.
- The `phone_website` switch (Admin → Vendors, migration 241) turns it off in about
  45 seconds with no deploy; `WEB_PHONE_APP=0` on the container does the same;
  `?view=desktop` does it for one phone.
- Check with `tests/e2e/phone-app-flow.mjs` and `phone-app-sweep.mjs`.

## App updates are quiet in the live app

On the `production` channel an update downloads without a word and is used the next
time the app is opened; every other build shows the blocking card
(`apps/mobile/lib/update-policy.ts`, asked for by the owner 2026-12-28). For a fix
people must take now, set `extra.importantUpdateFrom` in `apps/mobile/app.json` to the
same time as `LAST_COMMIT_TIME`: phones on older code get a slim "Update ready" bar on
the tab bar. Leave it set; moving it forward asks people again.

## A login can exist without a profile

Signup makes the login first (`auth.signUp`), then the profile
(`/api/auth/register`). Anything refused in between strands a person: their email
counts as taken and signing up again is impossible. So:

- Check whatever `register` can refuse **before** `signUp`: the 30-minute phone
  code (`/api/phone-otp/check`), a hole in the wizard, the username.
- A new refusal needs a `reason`, and a way out on both finish screens
  (`apps/mobile/components/finish-signup.tsx`, `apps/web/src/app/signup/finish`).
- Wizard steps move with `setStep((s) => (s === step ? s + 1 : s))`. A plain
  `s + 1` lets a double tap skip a step.
- `signup_starts` (239) holds the email of people who confirmed a phone and have
  no account yet. Deleted at signup, or after 60 days.

## Two Apify keys

`APIFY_TOKEN` is used first; when that account refuses, `APIFY_TOKEN_BACKUP` takes over
inside the same lookup (`apps/web/src/lib/apify-keys.ts`). Call Apify only through
`withApifyKey()`, or a call will stop when the first account runs out.

## An app update only reaches the store version it was made for

`mobile-update.yml` publishes for the versions in `app.json` (`version` is Android's,
`ios.version` is the iPhone's), so an iPhone on an older App Store version gets no
release at all. Those phones show an "Update Influnet" card that opens the App Store
(`packages/core/src/store-update.ts`), and the console has the audience "iPhones older
than ...". When a new iPhone version is **out** in the App Store, change `ios.version`
and `IPHONE_APP_WANTED` together, then run the workflow by hand on `staging` with
`iphone_version` set to the old version, so the old phones get the card.

## The stage machine has three exits and one way back

Leaving a stage is not always `advance`:

- **Mutual sign-off** — 6 of the 12 stages. Both sides PATCH
  `{action:'signoff'}`; the second one moves the stage. Send `stage_key` with it:
  if the project has moved on meanwhile, nothing is signed and the answer is
  `alreadyMoved`.
- **`advance`** — the `NON_SIGNOFF_STAGES`: `sent_for_review` (a fork, needs an
  explicit `stage_key`), `revisions`, and `shooting_in_progress` /
  `editing_in_progress`, which **the creator finishes alone** (migration 232, asked
  for by the owner 2026-12-27). An old app's `signoff` there from the creator is
  treated as `advance`; from the brand it is a 409.
- **`confirm_completion`** — `final_payment` only. `advance` is refused there.

One way back, `reopen_work` (migration 235, asked for by real customers
2026-12-28): a brand that approved by mistake sends the work back with a note,
only while the payment that follows is unpaid and no payment is waiting for an
answer. `reopen_for_rework()` is the only door; it takes back the approvals, so
the new version is approved again. `reworkStage()` in core says where it lands.

`ALLOWED_TRANSITIONS` in `packages/core` is the single source of truth, and it
is **not** the array order: `revisions` is followed in `STAGES` by
`final_approval`, but its only legal edge goes *back* to `sent_for_review`.
Walking the array skips the re-review a brand is supposed to do.

People never see the twelve stages. `projectMoment()` in
`packages/core/src/project-moment.ts` turns them into four steps and one job with
one button, for the app and the website alike, and `runProjectAct()` holds the
calls behind each button. Change the words or the button there, not in a screen.
It needs `project.now` from `/api/projects` (`lib/project-now.ts`): paid, claim
pending, draft sent, change asked for.

## Writing to `stage_progress` (jsonb)

Never read-modify-write it from application code. Two people confirming at the
same instant both read a state with neither signature, and the second write
clobbers the first — the `enforce_project_consent` trigger then rejects it,
which surfaced as a 500 with the user's click silently lost.

Use `record_stage_signoff()` / `revoke_stage_signoff()` (migration 114). They
take a row lock and write only the caller's own keys.

## Business approval is enforced by triggers, and the rule is not "approved only"

`approval_status` (`pending_review` / `approved` / `rejected`) is checked in the
API routes **and** by database triggers (migration 164), because RLS only says
"the owner may write" and every client holds the anon key plus the user's own JWT,
so PostgREST can be called directly. Before 164 a pending business could publish a
live campaign, and a rejected one could send a request, with one HTTP call.

The rules are deliberately different per action: a business **awaiting review may
send requests** (creators see an "unverified" flag, a July 2026 design decision;
only `rejected` is blocked), but must be **approved to create or publish a
campaign**. Do not "tighten" the request rule to approved-only without asking. A
new write path for either table needs no new check (the triggers cover it), but its
route should still return a clear 403 rather than surface the trigger's error.

## A business shows it is real, and a person decides

Migration 301. A brand sends one registration paper, or any two of: GST number, website or
social page, office location, photo of the shop, confirmed company email. The rule and every
word are in `packages/core/src/business-proof.ts`; `lib/business-check.ts` does the rest.

- **Being enough approves nobody.** It only lets them send it. Approval stays
  `approval_status`, set by the team, and the rules of migration 164 are unchanged.
- **`business_proofs`, `business_checks` and the `business-proofs` bucket are closed to every
  login**, team members and Claude included. Never add a policy, a grant or a public URL. A file
  opens only through `POST /api/admin/businesses/proof`, which writes the audit entry first.
- Files go with the account (`removeBusinessFiles()`); if they cannot be removed, neither is it.
- A decision carries the `sent_at` that was looked at, so nobody approves what has changed since.
- The installed app has no location of its own. `lib/office-place.ts` opens `/office-pin/<token>` in
  the phone's browser; `office-place.web.ts` asks the browser directly.
- We promise an answer in 2 business days (`businessCheckDue()`, Monday to Friday).

## A paid lookup waits 24 hours

Reading a social account costs money each time. Anything a person can press that does
it must call `takeCheck()` in `apps/web/src/lib/paid-checks.ts` first (migration 262)
and `undo()` it when the network never answered. Once per kind in 24 hours, counted
from the last one, not from midnight; looking for their link before an account is
proven has three tries. `enforceRateLimit` is not enough: it forgets on every deploy.
Tell the app when the button opens again (`next_check_at` and friends) so it can say so.

## A business must not lose the creator it came for

Most businesses tap a creator's link in an Instagram bio, and until 2027-01-02 the app
forgot whose page it was: 39 businesses, one had ever sent a request. The creator now
travels all the way (migration 306, `packages/core/src/brand-source.ts`):

- "Work with me" goes to `/signup?next=…requests/new?to=<id>`, and on a phone that page
  redirects to `/work-with/<username>`. Keep that `next`: it is what names the creator.
- The app opens on `influnet://work-with/<username>`. A new Android install carries the
  name through Google Play's `referrer`. The App Store carries nothing, so the link is
  copied and the app asks ("Which creator brought you here?", `app/brought-by.tsx`).
- `brand_sources` holds the answer, and Home shows that creator until the request is sent.

Business signup asks only for name, company, username, login, phone and industry. Address,
GST and website belong to the business check, never to signup.

## Payment gates open on a Razorpay capture, or on the creator's word

When Razorpay is configured, the gate checklist items for `advance_payment`,
`final_payment` and `quick_payment` cannot be ticked by hand — they open when
Razorpay confirms a real capture. Amounts are derived server-side from the
agreed terms and never taken from the client. Don't add a bypass "for testing";
the audit suite drives real test-mode orders and signs its own webhooks.

The one other way in (migration 230, asked for by the owner 2026-12-27): the brand
says it paid **outside** Razorpay, with the method and a screenshot, and the
**creator** confirms the money arrived. The brand's word never opens a gate.
`claim_outside_payment()` and `answer_outside_payment()` enforce who may do what
and derive the amount; `project_payment_claims` takes no direct writes.
Confirming adds a normal `paid` row to `project_payments` with its `method`
(`razorpay` for the rest), so every total and invoice already includes it.

Razorpay confirms it two ways, both through `settleCapturedProjectPayment()` in
`lib/payments/project-payment.ts`: the signed webhook, and a server-to-server
read of the order (`reconcileProjectPayments()`), which `GET` and `POST
/api/projects/[id]/payments` run first. The second exists because on
2026-10-15 the first real staging payment was captured while the webhook was
registered on a test account nobody could find — the gate stayed shut and the
business paid twice. Never settle from anything the client sends (checkout
handler payloads included); only from the signed webhook or Razorpay's API.

**Every Razorpay account needs a webhook per environment.** Dev and staging can
share one test account, but each needs its own webhook URL
(`https://<host>/api/payments/webhook`, events `payment.captured`,
`order.paid`, `payment.failed`) whose secret matches that environment's
`RAZORPAY_WEBHOOK_SECRET`. A webhook pointed at the wrong environment answers
200 `no-ledger-row`, so Razorpay never retries. Pro subscriptions still rely on
the webhook alone.

## Money for Pro can come in by hand, and only the team gives Pro

Migration 236. From **Subscribers** the team sends a payment card for a Pro
request; the creator pays on `/pay/<token>` (public, no login) and adds a
receipt. **Nothing the creator does gives Pro:** only
`approve_subscription_request()` does, called from the console. Only a super
admin can change the UPI ID or bank details. Store builds
(`EXPO_PUBLIC_HIDE_PRO_PURCHASE=1`) open the page in the phone's own browser.

## Influnet Support is one chat over many tickets

`/api/support/chat` joins a person's `support_tickets` into one thread
(`lib/support-chat.ts`, migration 237). It is not a Stream channel and never
appears among the conversations. The older `/api/support/tickets` routes stay for
installed apps. An `internal` message is a note for the team: never notify the
person about one, and never return one outside `/api/admin/support`.

A simple question gets an automatic answer (migration 291, `support-auto.ts`), and that
ticket is closed at once with `auto_state = 'answered'`. Anything about a problem, money
or safety must keep going to a person: add a test when you widen what is answered. A new
column on `support_tickets` or `ticket_messages` needs its own `GRANT SELECT` (272).

## The first collab's words are data

Every text of the first collab is a key in `packages/core/src/first-collab-text.ts`, drawn
with `collabSay()`, because the team edits them from the console (migration 290). Never
write one into a screen. See "First collab screens" in `docs/operations/ADMIN_CRM.md`.

**Free Pro is given and taken back only by `first_collab_reel_seen()`** (migration 300), from
what Instagram says about the reel. A failed or odd answer is "unknown" and must never count
as a miss. `status` keeps its old six values for old apps: `won` = Pro given and the reel has
to stay up, `missed` = reel removed and Pro taken back.

## Short signup, its lock, and the cards on opening

Migration 245. In the app a creator's account is made from five steps, and
Instagram is verified afterwards. Everything else signup used to ask is asked
later, one screen each (`app/setup/[item].tsx`), and pays stars once.

- **The flag only picks the signup. The database holds the lock.**
  `instagram_locked()` is true for an account made by the short signup
  (`creator_setup.short`) until its Instagram is proven. Turning `short_signup`
  off does not unlock anyone, and older accounts are never locked.
- A locked creator cannot apply or accept (triggers, plus 403s in the routes) and
  brands cannot find them. **A brand may still send them a request**: it is a
  reason to verify. The public page stays open, because its link is the proof.
- `creator_setup_items()` in SQL and `packages/core/src/setup.ts` list the same
  things; `tests/unit/short-signup.test.ts` compares them.
- **Cards on opening** are chosen by `app_card_next()` only. The app shows what it
  is given and reports `shown`. It goes last: after the daily star, and not at all
  in an opening where Today, a broadcast or the Pro card showed
  (`lib/popup-busy.ts`; a new pop-up that takes the screen must call it).
- `SHORT_SIGNUP_ENABLED` and `APP_CARDS_DEFAULT` are what applies until a super
  admin chooses in the console (App cards & signup). `deploy-dev.yml` sets both on
  for dev; everywhere else they are off.

**An Instagram name belongs to whoever proves it** (migration 246, asked for by the
owner 2026-12-30). Any number of people may type the same one; only a *verified*
claim makes it taken. When someone verifies, a trigger on `social_account_claims`
takes the name, its numbers and its picture from every other creator who typed it and
locks them (`creator_setup.lost_handle`) until they verify one of their own, old
accounts included. Brands with the same name are left alone. `tellLostInstagram()`
tells them once; call it after any new way of verifying.

**The deadline** (migration 247, asked for by the owner 2026-12-30). A locked creator
has `app_card_settings.verify_days` (7, set in the console) from joining, or from the
day they changed or lost their Instagram. `instagram_deadline()` works it out;
**"flagged" is that date having passed, never a stored value**. It refuses nothing
extra and deletes nothing: the app and the daily `verify` reminder say it, and the
console lists the accounts. Changing a verified Instagram takes the badge off by trigger.
Cities, the bio guess and each state's landmark are in `packages/core/src/places.ts`;
its picture keys must match `apps/mobile/lib/place-art.ts`.

The "how to verify" guide is one HTML drawing, `packages/core/src/verify-guide.ts`,
shown in a web view by the app and a frame by the website. When Instagram moves a
button, change it there.

## The Influnet link has to stay on Instagram

Verified means the link is there now, not that it once was (migration 258, asked for by
the owner 2026-12-30). A link that is taken off is asked for back, then the verification
is paused until it returns. "Could not tell" never counts as removed.

- **A paused creator still has a `verified` row in `social_account_claims`.** Ask
  `has_verified_instagram_ownership()`, never the row, whether somebody is verified.
- `instagram_link_record()` is the only place an answer changes anything, and
  `instagram_link_restore()` gives back exactly what the pause took.
- The mode is set in the console (Approvals, Instagram links): off, report, ask, ask
  then end. In report only test accounts are acted on.
- In the app the missing link is the first pop-up. A new pop-up that takes the screen
  calls `usePopupOpen` and waits with `useHeldForLink()`.

**A new feature people should hear about** needs three things: `useFeatureSeen('<key>')`
in its screen, an `app_cards` row with `need = 'new_<key>'`, and that need added to the
table's check, `app_need_open()` and the console's list. One is shown a day, never one
that phone has opened.

**Stars spent on a page design are never written to `creator_stars`.** What is left is
earned minus `creator_page_designs.stars_paid`, so spending cannot lower a level.

## The admin CRM can message real people

`/dashboard/admin/broadcasts` sends real push notifications, in-app pop-ups and
email to real accounts (migration 157, `lib/broadcasts.ts`). **Dev holds real
push tokens belonging to real testers**, so before running anything that could
send:

- set **`BROADCAST_DRY_RUN=true`** (records everything, calls nothing), or
- flip the `vendor_expo_push` kill switch off, or
- target a segment of only your own test devices.

The same rule as `NOTIFY_EMAILS_ENABLED`, for the same reason. `.claude/launch.json`'s
`web-e2e` profile sets both.

Other things that are easy to get wrong here:

- **Reports go through ONE route**, `/api/admin/insights/<module>`, with the module
  whitelisted in `lib/admin-insights.ts`. A new report is a row there plus a page —
  never a query built from a client-supplied table or column name.
- **`withAdmin` returns a service-role client with no `auth.uid()`.** Every
  `admin_*` RPC guards itself with `is_admin()`, so it must be called through
  `callerClient(req)` or it raises `forbidden`.
- **Never count rows in Node.** PostgREST caps a response at Max Rows (1000),
  which silently froze the Overview tiles. Count in SQL.
- **All admin reporting is IST.** Bucket by
  `(created_at AT TIME ZONE 'Asia/Kolkata')::date`, never `created_at::date`.
- **Deletion is fail-closed:** the tombstone (153) is written *before*
  `auth.admin.deleteUser`, and if it cannot be written the account is not deleted.
- **History starts at the migration.** DAU, cohorts, app versions, search and push
  delivery only exist from 152/156/157/160 onward; the screens say so rather than
  drawing an empty chart that reads as "the business died".

## The admin console has a team: super admin → admin → staff

Migration 176. A **super admin** (`profiles.is_super_admin`, made only by
`scripts/create-admin.mjs --super`) holds everything. From **Team & roles** it
creates **admins** and **staff**, each holding a `view` or `manage` level per
console section and a set of hidden field groups (email, phone, money,
location, device). An admin with Team access creates staff — never another
admin — and only from within its own access. Staff create nobody. The rule is
enforced in SQL (`admin_grant_problem`, `admin_can_manage`) and mirrored in
`lib/admin-access.ts` for the UI.

- **One email can be both a customer and a team member, as two logins.** The team login
  is kept as `name+influnet-team@domain` (`lib/team-email.ts`); the person types their
  normal email on `/login` and the password decides which one opens. Never merge them
  into one login: a customer's app session would then pass `is_admin()`. Show
  `inboxOf(email)`, never the tagged address.
- **A new `/api/admin` route answers 404 to the whole team until you place it in a
  section.** `withAdmin` maps the path to a section through `ADMIN_MODULES` in
  `lib/admin-access.ts`; only the console owner opens an unmapped path.
  `tests/unit/admin-access.test.ts` fails if a route, insight report or console
  page has no section — that is the reminder, not a bug in the test.
- **GET needs `view`; every other method needs `manage`.** A route that changes
  state on GET would be reachable by view-only staff. Don't.
- **Answer with `adminJson(req, …)`, never `NextResponse.json`**, and pass CSV
  rows through `adminRows`. That is where hidden fields are masked. Masking is
  on the way out only — the data client still sees real values, so a broadcast
  still reaches the real address.
- **Adding a section is two changes:** a row in `ADMIN_MODULES` and a migration
  replacing `admin_delegable_modules()`. The unit test compares the two.
- **Every member keeps `role = 'admin'`,** so `is_admin()` is still true for
  staff, and a disabled member fails it. `is_admin()` alone is therefore not
  a guard: every `admin_*` RPC must start with
  `admin_has_permission('<section>', 'view'|'manage')` (migrations 196, 201),
  because staff can call RPCs directly through PostgREST. **Hidden-field
  masking is still API-only:** an RPC returns real emails and phones to any
  staff member holding its section.
- **No row is not the same as no table.** An admin with no `admin_members` row
  is refused; a database where the table does not exist yet (176 unapplied)
  keeps the pre-team behaviour.

## Suspending an account, and taking Verified away

Migration 269. Both are enforced in the database, because anyone can call
PostgREST with their own login.

- **Suspended** (`account_suspensions`): a statement trigger on every public table
  refuses that login's writes, and `attach_suspension_guard()` adds it to tables
  created later, at the next suspension. The API answers **403 with
  `code: account_suspended`, never 401** (an app signs out on 401 and would loop).
  `GET` and `DELETE /api/profile` stay open: apps read a refusal there as "signup
  not finished". A new list or public page of people needs
  `account_suspended()` in it; a new way of mailing that skips `sendEmail()` must
  skip suspended addresses itself. Projects and money are never touched.
- **Verified removed** (`verified_holds`): triggers keep both
  `profiles.verified_badge` and `influencer_profiles.is_verified` off, so no check
  or link restore (258) brings it back. Only `admin_restore_verified()` does, and
  only where the Instagram proof still stands. It is not the 258 pause.

## Claude reads Influnet through `/api/mcp`

Migration 265, `apps/web/src/lib/mcp/`, guide in
[docs/operations/CLAUDE_MCP.md](docs/operations/CLAUDE_MCP.md). It ships switched off.

- **Its token can never change anything.** `propose_action` saves a request; the
  owner approves it on `/dashboard/admin/control`, and it runs the console's own route
  with their sign-in. Do not add a tool that writes.
- **An admin GET route must stay a read.** Claude calls them through `mcpReadRequest()`.
- A new report needs its function in `mcp_report()`; a new table is closed to it until a
  migration runs `mcp_reader_sync()`.

## One owner above the super admins, whom nobody else can see

Migrations 266, 272 and 273, guide in [docs/operations/CONTROL_ROOM.md](docs/operations/CONTROL_ROOM.md).
`console_owner` holds one row. No page can change who the owner is; only
`scripts/create-admin.mjs --owner` can.

- **The owner's login opens on one Mac, with its fingerprint** (migration 275,
  `lib/owner-door.ts`). A password and an authenticator code lead only to registering
  that Mac. `is_admin()` and `withAdmin` both check it, so a script that signs in as the
  owner is refused: use another super admin, or `tests/e2e/verify-275-one-mac.mjs`.
- **The technical pages are the owner's alone** (`lib/admin-owner.ts`): health, vendors,
  errors, observability, rate limits, email, issues, Claude, control room. To every other
  admin, super admins included, the page and the API answer exactly like an address that
  does not exist. A new one goes in `app/dashboard/admin/(owner)/`, in `OWNER_NAV` and
  `OWNER_API`, and exports `adminNoRoute` for the methods it does not have.
  `proxy.ts` sends every console page that has no section to one "not found", because a
  `notFound()` inside the page answers 200.
- **No other admin may learn that this login exists.** A report that names team members
  joins `app_private.member_names`, never `profiles`, and a list of people leaves out
  `app_private.hidden_admin()`. A table column holding who did it (`granted_by`,
  `handled_by`) is not granted to `authenticated`. `adminJson` takes the owner's id and
  email out of every answer as a last net; a name it cannot know, so use
  `hiddenAdminFor(req)` where a route reads names itself.
- **The audit log is never changed for this.** Every entry is written; a policy leaves the
  owner's out for everyone else. Never credit the owner's work to another person: say
  "Influnet team".
- `tests/e2e/verify-272-private-owner.mjs` signs in as each kind of admin on dev and looks
  for any trace. Run it after adding a report.

- **`is_admin()` needs the sign-in to still exist** in `auth.sessions`, so signing an
  admin out works at once. Keep that condition when you replace the function.
- Requests are counted in `proxy.ts` and `withAdmin` (`lib/traffic-log.ts`): numbers
  and page names only. Never add an address, a query or a customer.

## Scheduled jobs run from the database, and every run leaves a row

Migration 251. `scheduled_jobs` holds each job and its switch, `job_runs` one row
per real run, and `job_health()` is what the health page and alerting read.

- **A product job goes on `pg_cron`, not a GitHub schedule**, which has run hours
  late. Two GitHub jobs showed green for months while skipping.
- **A missing setting must be seen.** A tick records `blocked`; it never raises,
  which would undo the record. A workflow exits 1.
- **Anything that messages people starts off**, has a dry run that claims nobody,
  and goes through `holdReason()` in `lib/job-runs.ts` (people limit, 21:00 to
  09:00 IST). If the run cannot be recorded, send nothing.
- **Clean-up that deletes** goes in its own `purge_x(p_count_only boolean)`,
  registered in `cleanup_steps`. Count only is the default.
- Run records hold counts only, never a name, email or phone.

## Reminders: one picker, two a day at most

Migration 285, guide in [docs/operations/REMINDERS.md](docs/operations/REMINDERS.md).
`pickNudge()` in core is the only thing that chooses a daily message; the timer, the
console's dry run and the tests all call it. Do not send a daily reminder any other way.

- A new message needs three things: a row in `NUDGE_MESSAGES`, its rows in
  `notify_people()`, its goal in `nudge_goal_met()`. It stays off until switched on.
- Words may only say what the database knows. Nothing invented to bring people in.
- Anything new that reaches people the same day must show up in `told_today` in
  `notify_people()`, or they get two.
- Every message has a `pose` of Inzu. Lines with his name are left out while his switch is off,
  so a message needs at least one line without it.

## One phone, several accounts

`push_devices` has one row per account **and** phone (migration 302), so an `expo_token` is not
unique. Sending the same words to many people must pick one row per token, as
`enqueue_broadcast_run()` does. A dead token is switched off for every account on it.

## Page designs: some cost stars, some go with a topic

Classic is what everyone starts with. Studio, Cover, Bento and the rest are `STAR_DESIGN_KEYS`
and can be priced. The 18 in `NICHE_DESIGNS` (one per entry in `NICHES`, migration 299) are
never sold: a creator gets the ones for their own topics once Instagram is verified and
`creator_setup_items` is all done. What they have used stays theirs if they change topic.

- A topic design costs 0 stars, so `page_design_get` refuses any design with a `niche`.
  Keep that line, or anyone can have them all for nothing.
- `page_design_all_topics` lists accounts that may use every one. It is for testing.
- The looks are `docs/design/mobile-v3/niches/<key>.css` and the drawing is
  `packages/core/src/page-designs/niche-render.ts`. After either CSS changes, run
  `node scripts/build-page-designs.mjs` and commit what it writes for both clients.
- Names are sized from the font's own letter widths, or "Mohammed" is cut off. After changing a
  design's font or name size, run `node scripts/measure-name-widths.mjs`.
- Pictures live in `apps/web/public/page-designs`. The app loads them by address; the
  website imports them in `design/art.ts`, because influnet.io only forwards `/_next/static`.
- A new topic needs: `NICHES`, `NICHE_DESIGNS`, a CSS file, a `DRAW` entry, a font in
  `niche-fonts.ts`, a still in the app, and a row in a migration. A unit test compares them.

## Testing

`tests/e2e/` holds an API-level multi-account harness — far faster than the
Playwright phases beside it, and the only way to test genuine simultaneity.
See `docs/operations/FULL_FLOW_AUDIT_2026-08-08.md`. Run
`seed-personas.mjs` first; every phase then runs standalone and re-runs cleanly.

- `lib/sql.mjs` gives real SQL via the Supabase **Management API** (uses
  `SUPABASE_ACCESS_TOKEN`, already in `.env.local`). Use it for schema and
  migration-state questions PostgREST can't answer. It throttles — batch
  statements into one call.
- **Turn off `NOTIFY_EMAILS_ENABLED` before a run and restore it after.** The
  personas use `@influnet-audit.test`, which hard-bounces and damages the Resend
  domain reputation.
- `auth:register` is rate-limited **per IP**, 10/min. The seeder paces itself.

## Migrations

`scripts/apply-migration.mjs <version>` applies one file and records it. CI
applies them automatically on deploy (`supabase db push --include-all`).

Pin the Supabase CLI to **2.111.0** — 2.112.0 broke `supabase link`. Never
`version: latest` in a workflow.

## Branches: work flows one way

`dev` is where everything is written. `staging` only ever *receives* — via a
pull request, never a direct push. A ruleset on the remote enforces this.

Two rules keep the two branches from drifting:

1. **Never commit to `staging` directly**, including "just a CI tweak". Three
   such commits (the OTP template rename, the staging email env, a CLI-pin
   comment) sat only on staging from 2026-08-07 to 2026-08-10. The template
   rename mattered: `dev`'s edge function kept the retired
   `Login_Verification_OTP`, which 2Factor silently downgrades to a **voice
   call** while still returning `Success` and billing an SMS credit.
2. **If something did land on staging, back-merge it** (`git merge
   origin/staging` from `dev`) rather than cherry-picking, so the next
   `dev → staging` PR doesn't propose reverting staging's own config.

`git log origin/staging..origin/dev` should be empty before you open that PR.

Staging-only *config* is fine and expected — `deploy-staging.yml` is scoped to
`push: branches: [staging]` and cannot fire from `dev`. It is staging-only
*code* that is the bug.

**No required status checks on `staging`, deliberately.** `ci.yml` runs on `dev`
only because its integration tests depend on live dev-DB state, and a
paths-filtered workflow as a required check leaves a PR stuck on "Expected —
waiting for status" forever. See `docs/operations/CICD_INSTRUCTIONS_2026-08-06.md`
§2 and §7.2.

## Environments

`dev` and `staging` have **their own Supabase project** each. Staging is not
dev's database; a row missing in one proves nothing about the other. Check which
project you're pointed at before concluding anything.

**There is no production tier yet, and this surprises people.** `main` does not
exist on `origin`, so `deploy-prod.yml` has never fired — and its `production`
environment points at the *staging* Supabase project
(`aokdansyqxracuwsosji`), which is why that workflow has no migrate job. The
mobile `production` EAS profile points at staging too. Treat "production" in
config as a name, not a place, until
[docs/operations/HANDOVER.md](docs/operations/HANDOVER.md) P0.1/P0.2 are done.

On staging, the `qacreator` fixture is load-bearing for deploy smoke tests —
never purge it.

<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->
