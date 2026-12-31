# The control room

Built 2026-12-31. `/dashboard/admin/control`: one page for one person, the **owner**.

## Who can open it

Only the owner, signed in with password **and** authenticator app. Other super admins,
admins and staff are refused by the page, the API and the database.

- When migration 266 runs and there is exactly one super admin, that account becomes the
  owner. With none or several, nobody is, and the page stays shut.
- To choose or change the owner, from a computer that holds the service key:
  `node scripts/create-admin.mjs --email <address> --super --owner --confirm`. It ends the last
  owner's Claude connections. No page or API can do this.
- Another super admin cannot change the owner's email or password in the console.

## What is on it

| Part | What it shows |
|---|---|
| Claude needs your approval | Only what Claude asked for. The team's approvals stay on their own page |
| Health | What is down or not set up, database speed and size, server uptime and memory, open bugs |
| Services | **Check now** calls every outside service, both websites, the servers, the latest builds and the timed jobs, and says which answered, what is left and what it costs |
| Requests | Every request by minute, hour or day, by where it came from, and how many failed |
| Admins signed in | Each sign-in: who, device, address, second factor, minutes today, pages opened. **Sign out** ends one, or all others |

It refreshes every 30 seconds while it is on screen.

## What "Check now" does

It uses the same readers as the morning summary (`lib/service-summary/readers.ts`, plus
`live.ts` for websites, servers and builds). Every call is free and reads only. It is not
part of the 30-second refresh, and one answer is kept for a minute. Claude gets the same
answer from `system_status`, part `live_checks`.

- **Expo** is judged by its own status page, and Sentry too when no reading key is set.
- **2Factor** and **PostHog** say "Not set up here" until `TWOFACTOR_API_KEY`, or
  `POSTHOG_PERSONAL_API_KEY` and `POSTHOG_PROJECT_ID`, are on the server.
- **Builds** come from GitHub without a key, because the repository is public.
- **Azure cost, processor and memory** need the server to have its own Azure identity
  with two roles that only read: *Cost Management Reader* on the subscription, and a custom
  role holding only `Microsoft.Insights/metrics/read`. Do not use *Reader* or *Monitoring
  Reader*: they can read the app's settings, and our keys are in them. Then set
  `AZURE_COST_SUBSCRIPTION_ID` and `AZURE_SERVERS` (the two container app ids, comma-separated).

## Good to know

- **Sign out works at once.** The sign-in is deleted, so the API refuses its next request
  and `is_admin()` refuses the key it still holds. It does not stop them signing in again:
  disable the account on **Team & roles** for that.
- **Counting starts when this ships.** Requests and pages are kept for 30 days. Up to 15
  seconds of counting is lost when a server stops.
- "Server" figures are for the one server that answered. There can be more than one.
- "Failed on our side" counts answers our code gave as errors, not a crashed server.
- The page an admin was on is what their browser said. Good for a look, not evidence.
