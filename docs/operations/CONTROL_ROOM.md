# The control room

Built 2026-12-31. `/dashboard/admin/control`: one page for one person, the **owner**.

## Who can open it

Only the owner (shown as **Developer**), with the password **and** the fingerprint of one
registered Mac. The same goes for every
technical page: system health, vendors, error log, observability, rate limits, email, issues
and Claude. For other super admins, admins and staff these addresses do not exist, and
nothing in the console tells them this login does: not the menu, the team list, the user
list, the counts, the audit log or a report.

- Nobody is the owner until one is chosen by hand (migration 272). Until then nobody can
  open the technical pages.
- To choose or change the owner, from a computer that holds the service key:
  `node scripts/create-admin.mjs --email <address> --super --owner --confirm`. It ends the last
  owner's Claude connections. No page or API can do this.
- Another super admin cannot change the owner's email or password in the console.
- Everything the owner does is still written to the audit log. Only the owner is shown those
  entries. Where the team has to see that something was done, it says "Influnet team".
- Use an address that belongs to no customer account. **The repository is public: never
  write the live address in it.**
- **First time:** sign in with the password, set up the authenticator app, then press
  **Register this Mac** in Chrome. From then on the password and the fingerprint open it,
  and only there. The fingerprint is asked again after 12 hours, and to connect Claude.
- The key stays in the Mac's chip. A key that iCloud Keychain or Google Password Manager
  would copy to other devices is refused. It belongs to the browser that made it: use the
  same Chrome profile. Clearing Chrome's passkeys removes it.
- **Lost or replaced Mac:** `node scripts/create-admin.mjs --email <address> --forget-mac
  --confirm` with the service key, then register the new one with the password and the
  authenticator code. Keep the authenticator somewhere other than that Mac.
- Lost the authenticator? `scripts/reset-admin-mfa.mjs`, with the service key.

## What can still be found out

- Anyone who reads this repository learns that a control room exists, not whose it is.
- `/api/mcp` and `/.well-known/oauth-*` answer everybody, because Claude needs them. They
  name nobody.
- Whoever holds the Supabase, GitHub or Azure accounts can see everything.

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
