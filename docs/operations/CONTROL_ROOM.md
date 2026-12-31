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
| Requests | Every request by minute, hour or day, by where it came from, and how many failed |
| Admins signed in | Each sign-in: who, device, address, second factor, minutes today, pages opened. **Sign out** ends one, or all others |

It refreshes every 30 seconds while it is on screen.

## Good to know

- **Sign out works at once.** The sign-in is deleted, so the API refuses its next request
  and `is_admin()` refuses the key it still holds. It does not stop them signing in again:
  disable the account on **Team & roles** for that.
- **Counting starts when this ships.** Requests and pages are kept for 30 days. Up to 15
  seconds of counting is lost when a server stops.
- "Server" figures are for the one server that answered. There can be more than one.
- "Failed on our side" counts answers our code gave as errors, not a crashed server.
- The page an admin was on is what their browser said. Good for a look, not evidence.
