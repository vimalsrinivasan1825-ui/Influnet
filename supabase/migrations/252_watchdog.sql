-- 252: what the every-minute check needs from the database.
--
-- On 28 December 2026 nobody could sign up for 11 hours and nothing told us. The
-- app now looks for trouble once a minute (lib/watchdog); this gives it one row
-- to remember things in, a way for only one copy of the app to do the work, and
-- the counts it judges. Counts only: no name, phone or email leaves here.
CREATE TABLE IF NOT EXISTS public.watchdog_state (
  id                 BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  last_run_at        TIMESTAMPTZ NOT NULL DEFAULT '-infinity',
  login_failures     INTEGER NOT NULL DEFAULT 0,
  credit_checked_at  TIMESTAMPTZ,
  credit_history     JSONB NOT NULL DEFAULT '{}'::jsonb,
  credit_last        JSONB,
  -- Which Sentry bugs have been told to the Teams channel (lib/watchdog/sentry-watch).
  sentry_watch       JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- People in a row before it counts as a fault. NULL = that check is off.
  stuck_signups_limit INTEGER CHECK (stuck_signups_limit > 0),
  unused_codes_limit  INTEGER CHECK (unused_codes_limit > 0)
);
COMMENT ON COLUMN public.watchdog_state.stuck_signups_limit IS
  'Off (NULL) until chosen from real history: docs/operations/RUNBOOK.md, Alerts.';
INSERT INTO public.watchdog_state (id) VALUES (TRUE) ON CONFLICT DO NOTHING;
ALTER TABLE public.watchdog_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.watchdog_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.watchdog_state TO service_role;

-- The state row for the one copy of the app that gets this minute; nothing for
-- the others. 50 seconds, so a timer firing slightly early is not skipped.
CREATE OR REPLACE FUNCTION public.watchdog_claim()
RETURNS SETOF public.watchdog_state
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE watchdog_state SET last_run_at = now()
   WHERE id AND last_run_at < now() - INTERVAL '50 seconds'
  RETURNING *;
$$;

CREATE OR REPLACE FUNCTION public.watchdog_signals()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH
  -- "In a row" counts back from the latest person to the first who got through.
  -- It is 0 unless the latest one is recent, so a quiet night after a few
  -- people gave up does not ring all night.
  confirmed AS (
    SELECT row_number() OVER (ORDER BY max(s.verified_at) DESC) AS n,
           max(s.verified_at) AS at,
           EXISTS (SELECT 1 FROM profiles p WHERE normalize_indian_phone(p.phone) = s.phone_e164) AS fine
    FROM phone_otp_sessions s
    WHERE s.purpose = 'signup'
      AND s.verified_at BETWEEN now() - INTERVAL '24 hours' AND now() - INTERVAL '20 minutes'
    GROUP BY s.phone_e164
  ),
  sent AS (
    SELECT row_number() OVER (ORDER BY max(s.created_at) DESC) AS n,
           max(s.created_at) AS at,
           bool_or(s.verified_at IS NOT NULL) AS fine
    FROM phone_otp_sessions s
    WHERE s.created_at BETWEEN now() - INTERVAL '24 hours' AND now() - INTERVAL '10 minutes'
    GROUP BY s.phone_e164
  ),
  -- The same six hours of the day, over the last two weeks. The middle value,
  -- so one campaign day does not make every normal day look quiet.
  usual AS (
    SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY c.n) AS n
    FROM (
      SELECT count(p.id) AS n
      FROM generate_series(1, 14) AS d(day)
      LEFT JOIN profiles p
        ON p.created_at BETWEEN now() - make_interval(days => d.day, hours => 6) AND now() - make_interval(days => d.day)
      GROUP BY d.day
    ) c
  )
  SELECT jsonb_build_object(
    'codes_refused', (
      SELECT count(DISTINCT phone_e164) FROM phone_otp_audit_log
       WHERE status = 'provider_failed' AND created_at > now() - INTERVAL '15 minutes'),
    'confirmed_no_account_in_a_row', (
      SELECT CASE WHEN max(at) > now() - INTERVAL '35 minutes'
                  THEN coalesce(min(n) FILTER (WHERE fine) - 1, count(*)) ELSE 0 END FROM confirmed),
    'codes_unused_in_a_row', (
      SELECT CASE WHEN max(at) > now() - INTERVAL '25 minutes'
                  THEN coalesce(min(n) FILTER (WHERE fine) - 1, count(*)) ELSE 0 END FROM sent),
    'signups', (SELECT count(*) FROM profiles WHERE created_at > now() - INTERVAL '6 hours'),
    'signups_usual', (SELECT n FROM usual),
    'emails_failed', (
      SELECT count(*) FROM email_deliveries
       WHERE status = 'failed' AND created_at > now() - INTERVAL '30 minutes'),
    'emails_tried', (
      SELECT count(*) FROM email_deliveries
       WHERE status <> 'skipped' AND created_at > now() - INTERVAL '30 minutes'),
    'emails_day', (
      SELECT count(*) FROM email_deliveries
       WHERE status NOT IN ('skipped', 'failed') AND created_at > now() - INTERVAL '24 hours'),
    'emails_day_cap', (SELECT global_daily_cap FROM email_settings WHERE id)
  );
$$;

REVOKE ALL ON FUNCTION public.watchdog_claim(), public.watchdog_signals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.watchdog_claim(), public.watchdog_signals() TO service_role;
