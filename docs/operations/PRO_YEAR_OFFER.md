# The Pro year offer

₹999 buys **one year** of Pro instead of one month, for the first 1,000 customers.
Asked for by the owner on 2026-12-31. Migrations 280 and 281. It ships **switched off**.

## Switching it on or off

Admin console → **Premium subscribers** → **Pro offer** → Change. Super admin only, no
release needed. Price, days, how many customers and an optional last day are all there.
The card also shows how many bought it.

## GST

Every price here and in the console is **before GST**. 18% is added when somebody pays: ₹999 becomes ₹1,178.82
(migration 307, `billing_settings.pro_gst_percent`). `pro_terms_for()` answers with the full amount in `paise` and the GST
part in `gst_paise`; the order keeps both. Reports count what was paid, GST included.

## The rules

- Everyone without Pro who is billed (creators) sees it while it is open. Nobody is
  ever shown that it is limited.
- When the places are taken, the last day passes or it is switched off, new buyers see
  the normal price. Anyone with a payment open keeps the price they were shown.
- One place for each customer, once. Paying again after the year is at the normal price.
- A checkout holds a place for 30 minutes, a request to the team for 7 days (for good
  once a receipt is in). Test accounts never use up a place, a voided payment frees its
  place, and somebody who deleted their account still counts.
- A payment that arrives late at the offer price is honoured, so the final number can
  end a little above the limit. It is never refused after they paid.
- A payment typed in under Manual payments does not count as an offer customer.

## Where it shows

| Place | What people see |
|---|---|
| Phone website, computer website, test app | The offer, their first name and the animation |
| Play Store app | The offer on the Plan screen. No "Pay now": they pay on the website or through the team |
| App Store app | The Plan screen without a price or an offer. The website shows both |
| Android with Google Play billing on | Google Play's own price, no offer |

Apple's rule 3.1.1 and Google's Payments policy do not allow an app that does not use
their billing to advertise a price or lead people to pay elsewhere. The owner chose on
2026-12-31 to try it on Android and to keep it off iPhone (`HIDE_PRO_PRICE`). If Google
objects, switch the offer off in the console: it goes at once. The normal price needs an
app update to hide again.

## How it is kept right

- `pro_terms_for(user)` is the only place that says what somebody pays and for how long.
- The price and the days are written on the order (`pro_orders`), the request
  (`subscription_requests.offer_*`) and the typed-in payment (`manual_payments`). What a
  payment gives is read back from there, never from the browser or the payment's notes.
- The limit is counted from those rows. `pro_offer` is locked while a place is taken, so
  two people cannot both take the last one.
- `shown` in the checkout call is only compared. If the price moved, the answer is 409
  `price_changed` and nothing is opened.

## In the reports

A plan is worth **what was paid ÷ the months it covers**: ₹999 for a year is ₹83.25 a
month, ₹999 for 30 days is ₹999, a plan given free is ₹0. The founder dashboard, Premium
subscribers and TCC's `plan.monthly_value` all use it (`pro_plan_monthly_paise`). Revenue
is still the money on the day it arrived. The founder dashboard's MRR used to count free
plans and test accounts at the full price, so it drops when this goes out.

## People who already paid ₹999 for a month

Nothing changes for them by itself. To give them the rest of a year, use **Grant Pro
manually** on the same page. Ask the owner first: these are real accounts.

## Tests

`supabase/tests/pro_year_offer_test.sql`, `supabase/tests/pro_year_offer_race.sh` (many
people, few places, at the same moment) and `apps/web/tests/unit/pro-offer.test.ts`.
