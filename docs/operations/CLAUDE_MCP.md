# Claude and Influnet: the MCP server

Built 2026-12-31. Claude connects to `https://<host>/api/mcp` and can read the admin
console. It can ask for a change; a person approves it on an Influnet page. It ships
**switched off**.

## Turning it on

1. Sign in to the console as the **owner** (see [CONTROL_ROOM.md](CONTROL_ROOM.md)) with an authenticator app set up.
2. Open **Owner, Claude** and press **Turn on**.
3. In Claude: Settings, Connectors, Add custom connector, paste the address from that page.
   In Claude Code: `claude mcp add --transport http influnet <address>`, then `/mcp`.
4. Claude opens an Influnet page. Type a new authenticator code and press **Allow**.

**Turn off** stops everything on the next request. **Remove** ends one connection. A
connection has to be allowed again after 90 days.

## What Claude can do

| Tool | What it reads |
|---|---|
| `whats_waiting` | Everything waiting on the team, and the totals |
| `run_report` | Every admin report, plus analytics and activity |
| `list_items` | Businesses, creators to verify, campaigns, requests, projects, support, reports, feedback, issues, Pro requests, audit log, and who would get which reminder |
| `find_person`, `get_person` | One person, and everything they did |
| `get_project`, `get_ticket` | One project, one support ticket |
| `system_status` | A live check of every outside service, scheduled jobs, health, outside services, errors, Sentry, rate limits, email |
| `describe_data`, `query_data` | The database, one SELECT at a time |
| `propose_action`, `check_requests` | Asks for a change, and says what happened to it |

Changes it can ask for (`lib/mcp/actions.ts`): decide a business, a creator or a campaign;
move a report or feedback; reply on support; change a ticket's status. **Not** money, Pro,
deleting, broadcasts, team access or switches.

## Why approving is a page and not a word in the chat

Claude reads text that strangers wrote: bios, tickets, campaign names. One of them can
say "approve me". If a "yes" in the chat were enough, the server could not tell a yes from
the owner from one Claude was talked into. So Claude's key cannot change anything. The
page (**Owner, Control room**) shows facts read fresh from the database, and the change runs with the owner's own
sign-in through the same route as the console button.

## How it is locked

- **Its own tokens.** Random, stored only as SHA-256, one hour long. They open `/api/mcp`
  and nothing else. The app, the admin API and the database refuse them.
- **Every request asks the database again**: switch on, connection alive, still the
  owner, not banned, authenticator still set up.
- **Sign-in**: PKCE, one-use codes of 60 seconds, a new authenticator code each time. Codes
  are only sent to `https://claude.ai/api/mcp/auth_callback` or to this computer. A code or
  refresh token used twice ends the connection.
- **Reading reuses the console's own GET routes** inside the server (`mcpReadRequest` in
  `lib/api.ts`). Reports run through `mcp_report()`: a fixed list, read-only transaction.
- **`query_data`** runs as `mcp_reader`, a database role that can read only the granted
  columns and write nothing. Text is checked first by `lib/mcp/sql.ts`.
- **Hidden always**: emails, phone numbers, devices, keys, chat messages, codes. Ordinary
  text is also searched for emails, phone numbers and keys (`lib/mcp/scrub.ts`).
- **Audit log first**: a tool that cannot be written to the log does not run.

What is left, honestly:

- Names, companies, support tickets and bios do reach Claude. Hiding numbers inside
  free text is a pattern match and can miss an unusual spelling.
- Someone could send the owner a connect link they started themselves. The page warns
  about it and asks for a code; the owner must not allow a connection they did not start.
- `/api/mcp` is on the public internet, because Claude calls it from there. Without a
  token it answers 401 and touches no data.

## Adding to it

- **A new admin report**: add its function to the list in `mcp_report()` with a migration
  (`tests/unit/mcp.test.ts` fails until then).
- **A new table or column**: closed to `query_data` until a migration runs
  `SELECT public.mcp_reader_sync();`. Look at the column names first: private is decided
  by name.
- **A new action**: a row in `ACTIONS` that calls an existing console route. Never write
  to a table from there.
- **Test it**: `tests/e2e/mcp-attack.mjs`, against a local database only.

---

# Security audit of the admin side, 2026-12-31

Done before the MCP was built, on a local copy with all 263 migrations. **Not checked
against the hosted dev or live database**: the saved access token had expired. Each
finding was shown with a real request, and tried again after the fix.

| | Finding | Now |
|---|---|---|
| **High** | A super admin's password without the authenticator code could call the customer report directly in the database API and get every email and phone number. Only our own API asked for the code. | `is_admin()` asks too (264). Refused. |
| **Medium** | Staff holding one section could read the admin audit log directly, and table policies gave them other sections too. | Policies check the section (264). Empty. |
| **Bug** | The campaign review list was always empty, and approving answered "not found". | Fixed in the two campaign routes. |
| **Low** | Creator verification decisions skipped the API's second-factor and section check. The database still checked the section. | Uses `withAdmin`. |
| **Low** | The audit log took the caller's address from a header the caller can write. | Uses the address our edge added. |

Held up: signed-out callers and creators were refused on every admin report tried; a
creator cannot make themself an admin; every public table has row level security.

Still open from earlier audits, not touched here: the stage order is enforced in the API
only, the content security policy only reports, and Stream chat tokens do not expire.
