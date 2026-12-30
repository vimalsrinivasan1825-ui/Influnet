-- 257: the daily service summary posted to the team's Teams channel.
--
-- A fourth daily job on the records of 251: 'services', switched off, at 09:00
-- IST. It messages no app user, so the people limit does not apply.
--
-- service_plans holds what no service tells us: price, renewal date, plan
-- limits. The owner edits them on System health. Only what was read from an
-- account is filled in; the rest stays empty, because nothing is guessed.

ALTER TABLE public.scheduled_jobs DROP CONSTRAINT IF EXISTS scheduled_jobs_switch;
ALTER TABLE public.scheduled_jobs ADD CONSTRAINT scheduled_jobs_switch
  CHECK ((job IN ('cleanup', 'digest', 'reminders', 'services')) = (mode IS NOT NULL));

INSERT INTO public.scheduled_jobs (job, name, mode, max_people, sort) VALUES
  ('services', 'Daily service summary to Teams', 'off', NULL, 35)
ON CONFLICT (job) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.service_plans (
  key           TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  price         NUMERIC(12, 2) CHECK (price >= 0),
  currency      TEXT CHECK (currency IN ('USD', 'INR')),
  cycle         TEXT CHECK (cycle IN ('monthly', 'yearly')),
  -- Any one renewal date; the next ones are counted from it.
  renews_on     DATE,
  monthly_limit INT CHECK (monthly_limit > 0),
  daily_limit   INT CHECK (daily_limit > 0),
  -- A prepaid balance under this is "recharge soon".
  low_mark      INT CHECK (low_mark > 0),
  sort          SMALLINT NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by    UUID
);

INSERT INTO public.service_plans (key, name, sort) VALUES
  ('apify',        'Instagram checks (Apify)',         10),
  ('azure',        'Servers (Azure)',                  20),
  ('supabase',     'Database and sign-in (Supabase)',  30),
  ('cloudinary',   'Pictures and video (Cloudinary)',  40),
  ('resend',       'Email (Resend)',                   50),
  ('twofactor',    'Sign-up text messages (2Factor)',  60),
  ('stream',       'Chat (Stream)',                    70),
  ('razorpay',     'Payments (Razorpay)',              80),
  ('sentry',       'Error reports (Sentry)',           90),
  ('posthog',      'Visitor numbers (PostHog)',       100),
  ('expo',         'App updates and phone alerts (Expo)', 110)
ON CONFLICT (key) DO NOTHING;

-- Free plans and their limits, as each account showed them on 30 Dec 2026. Only
-- where nothing has been typed in yet, so a later edit is never undone.
UPDATE public.service_plans SET price = 0, currency = 'USD', cycle = 'monthly', monthly_limit = 3000, daily_limit = 100
 WHERE key = 'resend' AND price IS NULL AND monthly_limit IS NULL AND daily_limit IS NULL;
UPDATE public.service_plans SET price = 0, currency = 'USD', cycle = 'monthly', monthly_limit = 5000, renews_on = DATE '2026-12-14'
 WHERE key = 'sentry' AND price IS NULL AND monthly_limit IS NULL AND renews_on IS NULL;
UPDATE public.service_plans SET price = 0, currency = 'USD', cycle = 'monthly'
 WHERE key = 'stream' AND price IS NULL;

ALTER TABLE public.service_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_plans FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON public.service_plans TO service_role;

-- 09:00 IST, tried again until it works: at most four times a day.
CREATE OR REPLACE FUNCTION public.services_tick()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s     public.nudge_settings%ROWTYPE;
  j     public.scheduled_jobs%ROWTYPE;
  v_ist TIMESTAMP := now() AT TIME ZONE 'Asia/Kolkata';
  v_id  BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('influnet-services'));
  UPDATE public.scheduled_jobs SET last_tick_at = now() WHERE job = 'services';
  SELECT * INTO j FROM public.scheduled_jobs WHERE job = 'services' AND mode <> 'off';
  IF NOT FOUND OR v_ist::TIME < TIME '09:00' THEN RETURN; END IF;
  SELECT * INTO s FROM public.nudge_settings;
  IF s.base_url IS NULL THEN
    PERFORM public.job_note_blocked(j.job, j.mode, 'Server address not set');
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.job_runs r
       WHERE r.job = j.job AND r.day = v_ist::DATE AND r.mode = j.mode AND r.status = 'ok')
     OR (SELECT count(*) FROM public.job_runs r
       WHERE r.job = j.job AND r.day = v_ist::DATE AND r.mode = j.mode) >= 4
     OR EXISTS (SELECT 1 FROM public.job_runs r
       WHERE r.job = j.job AND r.status IN ('requested', 'running') AND r.created_at > now() - INTERVAL '10 minutes')
  THEN RETURN; END IF;
  INSERT INTO public.job_runs (job, source, mode, status) VALUES (j.job, 'timer', j.mode, 'requested')
  RETURNING id INTO v_id;
  PERFORM net.http_post(
    url := s.base_url || '/api/cron/services', body := jsonb_build_object('run', v_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.token),
    timeout_milliseconds := 60000);
END;
$$;

REVOKE ALL ON FUNCTION public.services_tick() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('influnet-services', '*/15 3-6 * * *', 'SELECT public.services_tick()');
