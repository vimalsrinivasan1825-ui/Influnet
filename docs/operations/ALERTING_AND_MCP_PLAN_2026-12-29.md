# Alerting, automatic recovery and the Influnet MCP server: plan (2026-12-29)

**Status:** plan only. Nothing here is built.
**Trigger:** on 2026-12-28 Instagram lookups failed for 11 h 25 min because the
Apify credit ran out. 60 people confirmed their phone and could not finish signup.

**Goal:** a problem that stops users reaches us within a minute or two, the app
works around it by itself where it can, Claude investigates the rest, and the
founder can ask questions about the business from Claude.

Checked against `origin/dev` at `579370ff`, the live container's setting names,
GitHub Actions run logs and the live app's logs in Azure.

---

## 1. What the outage shows

The app detected the problem almost at once. Nothing passed it on.

| Time (IST, 28 Dec) | What happened | Who was told |
|---|---|---|
| 09:11:35 | First lookup refused: `insufficient_funds` | Nobody |
| 09:12:01 | App logged `[circuit] opened` and called the Sentry reporter | Nobody |
| 09:12 to 20:36 | 645 requests failed with "circuit open"; 200 log lines said the credit was used up | Nobody |
| 19:20 | Ninth and last `[circuit] opened` | Nobody |
| about 20:37 | A person noticed and changed the key | |

So this is not mainly a detection problem. **The missing piece is delivery, plus
an early warning before the credit reaches zero.**

`/api/health` stayed green throughout. It only checks the database, so an uptime
monitor alone would not have caught this.

## 2. What exists today

| Piece | State | Finding |
|---|---|---|
| Sentry sending (web, server, mobile JS) | Built | DSN is set on live. Whether alert rules exist in Sentry was not checked (no access) |
| Azure logs | Working | 30 days of searchable logs |
| Azure alerts | **None** | Zero metric alerts, zero action groups |
| Slack or any chat alert | **None** | No integration in the code |
| Admin "Observability" page | Built, **not connected** | `SENTRY_API_TOKEN`, `POSTHOG_PERSONAL_API_KEY` and `POSTHOG_PROJECT_ID` are not set on live |
| Nightly Claude autofix | Built, **failing** | Last 6 runs all failed. None of its secrets exist, including the Claude one |
| Broadcast job, "every 5 minutes" | Runs, **late** | GitHub really runs it every 4 to 8 hours |
| Daily maintenance job | **Does nothing** | `MAINTENANCE_ENDPOINT` is not set. It skips and reports success |
| Daily nudges job | **Does nothing** | `NUDGE_ENDPOINT` is not set. Same |
| Backup for Instagram checks | Live since the outage | Second Apify key, and manual signup while checks are down |
| PostHog, web and server | Good | About 30 event types sent |
| PostHog, mobile app | **Thin** | 5 event types. No signup steps, so phone drop-off is invisible |
| Admin console | Strong | 26 ready-made SQL reports, per-section access, hidden fields, audit log |

The maintenance job matters now. It carries the "verify your Instagram" reminders
built after the outage, Pro renewal reminders and the daily owner email. **None of
them go out until that setting exists.**

**Two rules follow:**
1. GitHub's scheduler cannot be used for alerting.
2. A job that skips must not report success.

## 3. Do first (settings, no new system)

| # | Action | Who |
|---|---|---|
| 1 | Put Apify on a paid plan. On 28 Dec use was about $1.75 a day against $5 of free credit, roughly 3 days per account | Owner |
| 2 | Set `MAINTENANCE_ENDPOINT` and `NUDGE_ENDPOINT`. Review first who would be messaged on the first run: these reach real people | Claude, after owner's yes |
| 3 | Check Razorpay webhooks: live rejected 8 calls for a bad signature on 27 and 28 Dec. Project payments have a second check; **Pro subscriptions rely on the webhook alone** | Claude + owner (Razorpay dashboard) |
| 4 | In Sentry, turn on email alerts for new and high-volume issues | Owner |

## 4. Part A: alerts within a minute or two

```
Live app ──(on failure, seconds)──┐
Watchdog job ──(every minute)─────┼──> incident record ──> Slack + email
Outside monitor ──(site down)─────┴───────────────────────> Slack + email (direct)
```

### A1. The app reports its own failures (seconds)
- New `lib/alerts.ts` and an `ops_incidents` table: key, severity, first seen, last
  seen, count, status, who acknowledged it.
- One incident per problem, enforced in the database, because live runs several
  copies of the app. On 28 Dec the circuit opened 9 times; that should be 1 message
  with a count, then an "all clear".
- Sends to a Slack webhook **and** email, so one broken channel does not hide it.
- Raised by: circuit opened; a vendor refusing our account (on the **first** refusal,
  not after four); running on the backup key; a rejected payment webhook.

### A2. A watchdog every minute (catches what has not failed yet)
- An Azure Container Apps scheduled job calling a new `/api/cron/watchdog`. It also
  takes over the broadcast, maintenance and nudge schedules from GitHub.

| Check | Warn | Critical |
|---|---|---|
| Apify credit (`/v2/users/me/limits`), both keys, hourly | 70% used or under 3 days left | 90% used |
| OTP balance (2Factor; endpoint to confirm) | 3 days left | 1 day left |
| **Phones confirmed vs accounts created**, last 30 min | below half the usual rate | 5+ confirmed, 0 created |
| Server errors in 5 min | 10 | 50 |
| Scheduled jobs: last real run | 1 missed | 2 missed |
| Payments failed in the last hour | 3 | 6 |

The third row matters most. It would have caught this outage **without knowing
anything about Apify**, and it will catch the next cause nobody predicted.
Thresholds are starting guesses; tune them after a week.

### A3. An outside monitor (when the whole app or Azure is down)
- Better Stack or UptimeRobot on `/api/health`, plus a heartbeat the watchdog pings.
  If the watchdog itself dies, the heartbeat stops and this alerts.
- Better Stack's free plan lists 10 monitors with Slack and email, checked every 3
  minutes. 30-second checks and phone calls are paid.

### A4. Where messages go
- `#influnet-critical`: signup, login, payments, site down. Phone notifications on.
- `#influnet-warnings`: credit running low, one-off errors.
- Sentry's own Slack integration needs its Team plan (listed at $26 a month). A1 posts
  to Slack directly, so it is **not needed** to start.

## 5. Part B: automatic recovery

**B1. Code handles the known failures, instantly.** This, not Claude, prevents a
repeat of 28 Dec.
- Instagram: main key, then backup key (live), then **HikerAPI**, then manual signup
  (live). HikerAPI code exists but is used only when Apify is not configured at all,
  and its key is not on the live container.
- Already fixed since the outage: "circuit open" now gives signup's "checks are down"
  answer instead of a server error.
- Add the same fallback thinking for OTP: today 2Factor is the only provider.

**B2. Claude handles the unknown ones, in minutes.**
- A critical incident calls a Claude Code routine's API trigger, which starts a cloud
  session around the clock. It reads Sentry, the incident and the code, then posts the
  cause and next step to Slack.
- If the fix is small and safe, it opens a pull request to `dev`.
- **It never merges, deploys, or changes payments, login, the database or messages to
  users.** `.github/autofix/PROMPT.md` already holds this list; reuse it.
- Signup is on that list, so for a signup outage Claude diagnoses and a person approves.
- Limit it to one run per incident. Error text comes from users, so it is treated as
  data, never as instructions.
- Claude cannot top up a vendor account. Only B1 and auto-recharge solve that.

**B3. Repair the nightly autofix** by adding its secrets (`docs/operations/AUTOFIX.md`),
in `report` mode for the first week.

## 6. Part C: analytics, so user behaviour is visible

1. **Mobile signup events**: started, role chosen, OTP sent, OTP confirmed, Instagram
   step, finished, and the error shown. Sent as an over-the-air update. Highest value,
   since that is where users were lost.
2. Connect the admin Observability page with the three missing read keys.
3. Four saved PostHog views: signup funnel by platform, request to paid project,
   weekly retention, and errors seen before leaving.
4. Decide on session replay separately. It is off on purpose because screens show
   personal data.

**Semrush is not for this.** It is a search-ranking tool. For influnet.io, start with
Google Search Console, which is free, and consider Semrush when SEO is a real channel.

## 7. Part D: the Influnet MCP server

> Built 2026-12-31, with approvals: [CLAUDE_MCP.md](CLAUDE_MCP.md).

**Connect today, no build:** Sentry (`mcp.sentry.dev`) and PostHog
(`mcp.posthog.com/mcp`, in read-only mode) run their own MCP servers.

**Build:** `/api/mcp` inside the existing web app, added to Claude as a custom connector.

| Tool | Answers | Source |
|---|---|---|
| `business_overview` | How are we doing this week? | founder, daily reports |
| `signup_funnel` | Where are people dropping off? | incomplete signups, `signup_starts`, OTP logs |
| `find_user`, `user_journey` | What happened to this person? | users, journey (migration 198) |
| `list_campaigns`, `list_requests`, `list_projects` | What is active or stuck? | marketplace sections |
| `payments_summary` | Money in, failed, Pro renewals | payments, subscribers |
| `support_and_feedback` | What are people complaining about? | support, feedback |
| `run_report` | Any of the 26 existing reports | `lib/admin-insights.ts` whitelist |
| `system_health`, `list_incidents` | Is anything broken? | Part A |

**Rules**
- **Read-only.** No approve, message, delete or refund tools in the first version.
- Uses the console's own access rules (`lib/admin-access.ts`), so a team member sees
  only their sections and hidden fields stay hidden.
- Emails and phone numbers are masked by default, even for a super admin.
- No free-form SQL. Every call is written to the audit log.
- Sign-in through Supabase's OAuth server, so reports run as the signed-in admin.

**To settle first:** that OAuth server is in beta; it must respect admin two-factor;
and its tokens must be refused by every route except `/api/mcp`. Test on `dev`. If it
does not hold up, use a separate small login layer rather than one shared secret key.

## 8. Order of work

| Step | Contents | Done when |
|---|---|---|
| 0 | Section 3 | Apify is paid; maintenance job returns HTTP 200 with real counts |
| 1 | A1 + Slack | Breaking the Apify key on `dev` produces one Slack message within a minute, then an all-clear |
| 2 | A2 + A3 | Pausing account creation on `dev` alerts; stopping the watchdog alerts |
| 3 | B1 | With both Apify keys broken on `dev`, a creator can still finish signup |
| 4 | C1 to C3 | The phone signup funnel shows every step |
| 5 | D | "Why did signups drop on 28 Dec?" is answered correctly from Claude |
| 6 | B2 + B3 | A planted bug on `dev` gets a correct diagnosis and pull request |

Steps 1 to 3 prevent a repeat. MCP comes before Claude's incident response because the
same tools give Claude the facts it needs to investigate.

Every step ends with a **drill**: break it on purpose on `dev` and time the message.
An alert nobody has tested is how this outage stayed silent.

## 9. Needed from the owner

1. Apify: paid plan, and a spending limit you are comfortable with.
2. Slack: a workspace and an incoming webhook for each of the two channels.
3. Sentry: read token and org admin to check alert rules. PostHog: a read-only key.
4. Better Stack or UptimeRobot account.
5. Claude: a token for the routine and nightly autofix.
6. HikerAPI: confirm the account is active and has credit.

Put keys in GitHub or the vendor's own settings, never in chat.

## Sources

[Apify limits API](https://docs.apify.com/api/v2/users-me-limits-get) ·
[Sentry pricing](https://sentry.io/pricing) ·
[Better Stack pricing](https://betterstack.com/uptime/pricing) ·
[PostHog MCP](https://posthog.com/docs/model-context-protocol) ·
[Claude Code routines](https://code.claude.com/docs/en/routines) ·
[Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) ·
[Supabase MCP authentication](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)
