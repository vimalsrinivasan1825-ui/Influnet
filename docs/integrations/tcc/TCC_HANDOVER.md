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
- `plan.monthly_value` and `payment_due.amount`: today's list price, not the price a subscriber signed up at.

## How `updated_at` works

It is the latest of: the profile rows, last activity, support tickets, applications, campaigns, projects, project payments, social claims, the subscription, and the moment a payment period or grace period ended. Deleting a related row does not move it; the daily full sync covers that.

## Known gap: deleted accounts

Deleting an account removes the profile, and the tombstone keeps no name or phone (on purpose, DPDP). TCC therefore never hears of the deletion and will keep its old copy, so agents could still call someone who left. The fix belongs in TCC: a list of deleted IDs it can act on.

## Who is left out

Admins and staff, anyone without a valid Indian mobile number, and test accounts. To exclude another account (a store-review or demo login), add its profile id to `tcc_excluded_accounts`.

## Before connecting

Check the privacy policy covers sharing customer contact details with the calling partner (DPDP Act, 2023).
