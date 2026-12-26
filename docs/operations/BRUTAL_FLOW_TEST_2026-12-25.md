# Brutal flow test — 2026-12-25

Every money and deal flow run end to end, attacked at each step, on the
committed `dev` code (`b23cd688`) served locally (production build, email off,
broadcasts dry) against the dev database, with Razorpay in **test mode**
(`rzp_test_`). Personas: brands sugar, boat, wakefit, plum; creators nisha,
arjunfit, kiran, sourav; outsiders kiran/nisha and wakefit/sugar.

| Run | Flow | Project | Passed |
|---|---|---|---|
| 1 | full (12 stages) | 563 | 90 / 93 |
| 2 | short_pay_after | 564 | 52 / 54 |
| 3 | short_pay_before | 565 | 49 / 51 |
| 4 | full | 566 | 81 / 84 |
| 5 | one side alone | 567 | proof of bug 3 |

Mobile: typecheck clean; `expo export` for iOS and Android bundles cleanly
(9.5 MB / 9.9 MB). Not run on a phone (no local simulator builds, by rule).

## What held under attack

Request: wrong role, outsider accepting, double-tap accept. Deal: advance above
budget, negative budget, outsider proposing or accepting, brand accepting its
own terms, **3 simultaneous accepts → exactly 1 project**. Every stage: outsider
sign-off, one signature moving a mutual stage, creator ticking a brand item,
creator approving its own work at review, review fork without a choice.
Payments: creator starting a payment, rival brand paying, **tampered amount**,
**forged webhook signature**, **half payment**, **wrong currency**, **replayed
webhook**, paying the same order twice, leaving a payment stage unpaid,
**skipping a payment stage by mutual agreement**, creator confirming completion
before being paid, paying into a completed project's API. After: outsider and
duplicate reviews, rating 6, outsider reading invoices.

## Bugs, most serious first

### 1. Paying twice is recorded as two payments (HIGH, real money)
**Proof:** project 563, a ₹10,000 deal, ledger shows ₹8,000 advance and
₹12,000 final paid: two orders per stage, both captured, both `paid`. No flag,
no refund, no alert. Same on quick_payment (564, 565).
**How it happens:** each Pay press creates a new Razorpay order
(`api/projects/[id]/payments/route.ts:186`), even while an unpaid one exists.
Two tabs, a double tap, a slow network retry or "Pay on web" from the phone
twice gives two live checkouts. `settleCapturedProjectPayment`
(`lib/payments/project-payment.ts:76-85`) only refuses to pay the *same order*
twice, never the *same stage*.
**Fix:**
1. `POST /payments`: if a `created` row exists for this project and stage and is
   under 30 minutes old, return that order instead of making a new one.
2. `settleCapturedProjectPayment`: if another `paid` row exists for the same
   `(project_id, stage_key)`, mark this one `duplicate` (new status), call
   Razorpay's refund API for it, notify the brand ("we refunded your second
   payment") and the admin Payments page. Never count it in invoices or GMV.
3. Migration: partial unique index on `project_payments (project_id, stage_key)
   WHERE status = 'paid'` as the database's last line.
4. Test: two orders, capture both, assert one `paid`, one `duplicate` plus a
   refund call.

### 2. One side can move a project through mutual stages alone (HIGH)
**Proof:** project 567: brand alone ticked "Scope & goals aligned (both)",
"Deliverables agreed in writing (both)", "Budget & timeline confirmed (both)"
and pressed `advance` twice; the project went collaboration_started →
project_discussion → advance_payment without the creator doing anything. In run
4 the creator did the same at shooting and editing.
**Two causes:**
- `action: 'advance'` (`api/projects/[id]/route.ts:194`) never checks
  `flow.nonSignoffStages`; it is meant only for sent_for_review and revisions.
- An item owned by `both` (`stage-items/route.ts:114`) is ticked by whoever
  taps first and counts for both sides.
**Fix:** in `advance`, refuse with 409 "This step needs both of you to sign
off" unless `flow.nonSignoffStages.has(current_stage)`. For `both` items,
store a tick per side (`done_by_business_at`, `done_by_creator_at`) and treat
the item as done only when both exist, or drop `both` and split each into a
brand item and a creator item. Mirror in the app (`stage/[stage].tsx:412`).
Add the database trigger from the 09-29 audit (current_stage changes only
through the sign-off RPC or the service path) so direct PATCH cannot do it
either.

### 3. Pay-before short projects close without delivery (MEDIUM)
**Proof:** project 565 (short_pay_before) went agreement → payment →
completed. The delivery stage ("Work delivered", "Delivery confirmed by brand")
never ran.
**Cause:** completion is allowed only at `paymentGateStage(flow)`
(`lib/project-stage-items.ts:129`), which is quick_payment in every flow. In
pay-before the payment comes *before* delivery.
**Fix:** allow `confirm_completion` at the flow's last stage before
`project_completed` (quick_delivery in pay-before) and require there that the
payment gate stage is paid. Payment confirmation should advance pay-before
projects to quick_delivery.

### 4. Both pressing "Confirm complete" at once → one gets a 500 (MEDIUM)
**Proof:** 565: simultaneous confirm gave 200 + 500; server log
`consent_violation: only the brand can confirm its own completion`.
**Cause:** `route.ts:743-771` reads both flags, then writes both back; the
creator's write carries the brand's stale flag and the trigger rejects it.
Same family as the sign-off clobber fixed by migration 114.
**Fix:** an RPC `record_completion_confirmation()` that row-locks and sets only
the caller's own flag (copy `record_stage_signoff()`), then completes when both
are true.

### 5. Proposals accept past and impossible due dates (LOW)
**Proof:** a proposal due 2020-01-01 was created and blocked the real one
("terms already awaiting a response"). `2027-02-30` gives a 500
(`22008 date/time field value out of range`).
**Fix:** `deal/route.ts:174`: refine to a real calendar date, not before today,
and `start_date` not after `due_date`. Same check in `owner-resources.ts` and
`personal-project-entries.ts` (the 500s found in the morning QA).

### 6. Proposing and cancelling a skip spams the other side (LOW)
**Proof:** 6 "skip proposed" notifications to one creator in one project.
**Fix:** dedupe key `skip:<project>:<stage>` for 24 h, and delete the unread
notification on `cancel_skip`.

### 7. Wrong person accepting a request gets a 500 (LOW)
`only_receiver_can_accept` from the RPC becomes "Failed to accept collab
request" 500 (`api/collabs/route.ts`, PATCH). Map it to 403. Same for other
known RPC exceptions: log them as warnings, not errors, so Sentry stays useful.

### 8. Rapid taps on sign-off get 429 with no explanation in the app (LOW)
A fast second sign-off returned 429 and did not register. Make the buttons
disable while a request is in flight (web and app) so people cannot hit it.

## Mobile app (iOS and Android)

| # | Finding | Fix | Needs store build? |
|---|---|---|---|
| M1 | **Brands cannot pay in the app.** Payment stages show "Pay on web", which opens an in-app browser that is not signed in, at `/dashboard/projects/<id>` without `next`. The brand signs in again, then pays; each tap can start another order (bug 1) | Short term: open `/login?next=/dashboard/projects/<id>` like `billing.tsx:299` does, and refresh the project when the app returns to foreground. Proper: in-app Razorpay checkout (react-native-razorpay) using the same order API | short term no; proper yes |
| M2 | **Old notification reopens.** `push.ts:183` re-reads `getLastNotificationResponseAsync()` every time `ready` turns true (login, account switch) and never clears it, so a user can be thrown to an old screen and the open is counted twice | Remember the handled `request.identifier`; call `clearLastNotificationResponseAsync()` after handling | no |
| M3 | **One Android channel at MAX for everything.** Marketing broadcasts arrive as heads-up alerts like payments; the only way to quiet them is turning off all Influnet notifications | Channels: Messages, Requests & projects, Payments (MAX); Tips & news (DEFAULT). Server sends `channelId` per type (`lib/expo-push.ts:56` is hard-coded `default`) | no |
| M4 | **No unread badge on the app icon** (`shouldSetBadge: false`) | Send `badge` = unread count with each push; `setBadgeCountAsync` on open | no |
| M5 | **No per-category push opt-out**, only email categories and the nudge switch | Push preferences per category in Settings, honoured in `notifyUser` | no |
| M6 | **No universal links / app links.** `influnet.io/<username>` and email links never open the app; `/.well-known/apple-app-site-association` and `assetlinks.json` are 404 | `ios.associatedDomains`, Android `intentFilters` with `autoVerify`, and the two files on influnet.io | yes |
| M7 | **Zero automated tests for the app** (no `test` script) | Add jest-expo with tests for `notification-link`, push routing, stage gating | no |
| M8 | 4 legacy push rows on dev with no platform, unseen 30+ days, still counted live | Disable rows unseen 60 days in the maintenance cron | no |

## Test data left on dev

Projects 563–567 between audit personas (test mode). 563 shows ₹20,000 paid
for a ₹10,000 deal because of bug 1, so dev's admin payment totals include it.
567 sits at advance_payment. Pending past-dated proposals from runs 1–4 remain.

## Re-run

Scripts used: session scratchpad `brutal-flow.mjs`, `probe-double.mjs`,
`probe-unilateral.mjs`. Worth adding to `tests/e2e/` as a phase once the fixes
land, so each bug above has a test that fails today and passes after.
