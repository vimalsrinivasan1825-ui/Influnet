# TCC Data API 1.1: what to add

Addendum to `TCC_DATA_API_GUIDE.md` (1.0). Written 17 Dec 2026 from what the five products' APIs actually sent to live TCC that night.

**Everything here is additive.** A 1.0 API keeps working unchanged. Each item makes one more TCC screen correct. Nothing here asks for more personal data: the new endpoint returns counts only.

## Why 1.1 is needed

TCC builds its Overview from two sources:

1. **The customer list** (`GET /customers`), read in full once a day. From it TCC knows *today's* totals: users, premium, active, listings. It is already working.
2. **History**, meaning what happened on each past day: sign-ups, deletions, premium bought, premium cancelled, renewals, money collected. **The customer list can't give this.** A deleted account is gone from it, a cancelled plan is overwritten by "Free", and a renewal leaves no trace. So on live today, Total churned and Total renewals show 0, deletions show only the few accounts the product still returns, and Revenue trend is ₹0 for every product. These figures are only what TCC has seen change since it started watching, not the product's real history.

1.1 closes that gap with one small endpoint of daily counts, three plan fields, and deleted-account stubs. It also makes `/meta` list what the API supports, so nobody has to guess which fields or endpoints a product offers.

### Why not open the whole database to TCC

TCC asks for named fields only, never "everything". An open API would hand a calling tool every customer's private data, break each time a product changes its tables, and give TCC no way to tell an empty field from a missing one. A fixed contract, plus `/meta` saying what is filled, gives TCC everything it shows and nothing else.

## 1. `/meta` says what the API supports

Add three keys to `GET /api/tcc/v1/meta`:

```json
{
  "api_version": "1.1",
  "endpoints": ["meta", "customers", "customers/{id}", "customers/lookup", "stats/daily"],
  "fields": ["name", "phone", "email", "city", "state", "registered_at", "last_active_at",
             "plan.name", "plan.is_paid", "plan.started_at", "plan.renews_at", "plan.cancelled_at",
             "plan.monthly_value", "usage.primary_count", "deleted_at"],
  "stats_since": "2025-03-01"
}
```

- `endpoints`: the routes this API serves.
- `fields`: every record field the product fills **when it has the value** (dotted for nested). A field not listed is one the product can't supply. TCC then shows "not sent by this product" instead of a wrong 0.
- `stats_since`: the first day `stats/daily` has data for (the launch date, or when records began).

## 2. New endpoint: `GET /api/tcc/v1/stats/daily`

Daily counts for the product, by India day. **No personal data, only numbers.**

`GET /api/tcc/v1/stats/daily?from=2026-01-01&to=2026-12-16`

| Param | Rule |
|---|---|
| `from`, `to` | `YYYY-MM-DD`, India days (Asia/Kolkata), inclusive. At most 400 days per call. Missing `to` = today. |

```json
{
  "app": "irondrobe",
  "timezone": "Asia/Kolkata",
  "currency": "INR",
  "days": [
    {
      "date": "2026-12-15",
      "signups": 14,
      "deletions": 1,
      "active_users": 212,
      "premium_started": 2,
      "premium_cancelled": 1,
      "renewals": 3,
      "revenue": 2495.00
    }
  ]
}
```

| Field | Meaning | If the product can't count it |
|---|---|---|
| `signups` | Accounts created that day | required |
| `deletions` | Accounts deleted that day | `null` |
| `active_users` | Distinct accounts that opened or used the app that day | `null` |
| `premium_started` | Accounts that went from free to paid that day (first payment) | `null` |
| `premium_cancelled` | Paid plans that ended that day: cancelled, expired or not renewed after grace. Count it on the day access ended. | `null` |
| `renewals` | Paid plans charged again for a new period that day | `null` |
| `revenue` | Money actually collected that day, in rupees, after refunds, before tax if possible | `null` |

Rules:
- One entry per day in the range, **including days with all zeros**, oldest first.
- Counts must not change for a closed day, except to correct a mistake.
- Same key, same errors, same rate limits as the other endpoints (`TCC_DATA_API_GUIDE.md` §3 and §2c).
- `400 invalid_request` for a bad date or a range over 400 days.

TCC reads this once a day (the last 400 days on first connect, then the last 7 days each time) and then uses it for the growth chart, Daily metrics, churn, renewals and Revenue trend. Where a product has no stats endpoint, TCC keeps counting from the customer list as it does today.

## 3. Three plan fields on the customer record

```json
"plan": {
  "name": "Pro Monthly",
  "is_paid": true,
  "started_at": "2026-10-01T05:30:00Z",
  "renews_at": "2026-11-01T05:30:00Z",
  "cancelled_at": null,
  "monthly_value": { "amount": 499.00, "currency": "INR" }
}
```

| Field | What it is |
|---|---|
| `plan.started_at` | When this customer **first** paid for the current paid plan. Already in 1.0, but most products leave it empty. |
| `plan.renews_at` | When the next charge is due. Already in 1.0, also mostly empty. |
| `plan.cancelled_at` **(new)** | When the last paid plan ended, for a customer who is now on free. `null` while paid or if never paid. |
| `plan.monthly_value` | What the paid plan is worth **per month** in rupees (a yearly ₹4,990 plan is 415.83). Needed for revenue and MRR. Only 1 in 5 StyleFleet records and almost no others send it today. |

## 4. Deleted accounts stay in the list as stubs

With `include_deleted=true` (TCC always sends it), return one stub per deleted account:

```json
{ "id": "u_8f2c91", "app": "irondrobe", "account_status": "deleted",
  "deleted_at": "2026-12-10T09:14:00Z", "registered_at": "2026-03-02T11:00:00Z",
  "updated_at": "2026-12-10T09:14:00Z",
  "name": null, "phone": null }
```

Only the id, the dates and `account_status`. **No name, phone or email** once the person deleted their account. TCC needs the stub to count deletions and to stop calling them.

## What each TCC screen reads

| TCC screen | Fields it needs |
|---|---|
| Overview: Total / new users | full customer list; `registered_at`; `stats/daily.signups` |
| Overview: Total active | `last_active_at`; `stats/daily.active_users` |
| Overview: Premium, new premium | `plan.is_paid`, `plan.started_at`; `stats/daily.premium_started` |
| Overview: Churned | `plan.cancelled_at`; `stats/daily.premium_cancelled` |
| Overview: Renewals | `plan.renews_at`; `stats/daily.renewals` |
| Overview: Deleted | deleted stubs with `deleted_at`; `stats/daily.deletions` |
| Revenue trend, map MRR | `plan.monthly_value`; `stats/daily.revenue` |
| Listings / orders / campaigns total | `usage.primary_count`, `usage.secondary_count` |
| Call queue routing, map, state filter | `state` (Indian state name), `city`, `preferred_language` |
| Customer type tabs | `customer_type` (one of `/meta` `customer_types`) |
| Incomplete sign-ups | `name` (blank name = incomplete, wanted) |
| Support tickets | `open_tickets[]` |
| Payments queue | `payment_due` |
| Onboarding stage, stuck customers | `onboarding.stage`, `onboarding.last_error` |
| Agent's customer card | `phone`, `alt_phone`, `email`, `business_name`, `app_version`, `platform`, `acquisition_source` |

## What each product sends today

Share of each product's records with the field filled, from live TCC's full sync on 17 Dec 2026 (Overview → "What each product's data includes" keeps this current). Influnet is from its dev API on 16 Dec.

| Field | RealBroks (9,549) | IronDrobe (1,459) | Vehigo (94) | StyleFleet (5) | Influnet dev (16) |
|---|---|---|---|---|---|
| `plan.monthly_value` | 0% | 0% | 1% | 20% | sent for Pro |
| `plan.started_at` | 0% | 1% | 1% | 20% | never |
| `plan.renews_at` | 0% | 1% | 1% | 20% | sent for Pro |
| deleted stubs (`deleted_at`) | 2% | 1% | 4% | 20% | never |
| `last_active_at` | 83% | 98% | 96% | 80% | 44% |
| `state` | 91% | 70% | **0%** | **0%** | 88% |
| `customer_type` | 95% | **0%** | 100% | 100% | 100% |
| `name` | 100% | 69% | 100% | 100% | 100% |
| `email` | 11% | **0%** | 3% | **0%** | 100% |
| `preferred_language` | 98% | **1%** | 96% | **0%** | 44% |
| `platform`, `app_version` | 51% | 36% | 95% | 80% | 13% |
| `acquisition_source` | 0% | 0% | 0% | 0% | never |
| `open_tickets` | 0% | 0% | 0% | 20% | 0% |
| `payment_due` | 0% | 0% | 0% | 0% | 0% |
| `stats/daily` | no | no | no | no | no |
