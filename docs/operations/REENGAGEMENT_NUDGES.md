# Re-engagement nudges (removed)

The once-a-day "you've been away" job (`/api/cron/nudges` and its GitHub
workflow) was removed on 2026-12-30. It had never run: its address was never
set. The daily engine (migration 224, `/api/cron/engage`) covers the same
reasons and more, chosen per person, one reminder a day. **Do not bring the old
job back to "turn reminders on"**: use the Reminders screen, starting with test
accounts. See [REMINDERS.md](REMINDERS.md).

What is left of it:

- `profiles.last_active_at`, `touch_last_active()` and
  `profiles.nudges_opt_out` (migration 142) are still used.
- The opt-out toggle in web and mobile settings still applies to the daily engine.
- `nudge_candidates()` stays in the database, unused. The system health page
  uses it only to tell that migration 142 is applied.

How scheduled jobs run and are watched now:
[ADMIN_CRM.md](ADMIN_CRM.md), section 4.
