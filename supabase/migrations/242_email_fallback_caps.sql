-- Migration 242: email is the second channel, with limits and reporting.
--
-- Until now every opted-in notification mailed at once, whether or not the
-- person had already seen it in the app or on their phone. This adds:
--
--   email_settings — the limits, editable from Admin → Emails.
--   email_outbox   — activity mail waits here first. It is dropped if the
--                    person sees the notification or opens the app in time.
--   subject        — on the ledger, so mail we did not send ourselves (sign-in
--                    mail from Supabase, recorded by the Resend webhook) says
--                    what it was.
--
-- Everything here is service-role only.

CREATE TABLE IF NOT EXISTS public.email_settings (
  id                     boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- How long activity mail waits for the person to see it. 0 = send at once.
  fallback_delay_minutes integer NOT NULL DEFAULT 10 CHECK (fallback_delay_minutes BETWEEN 0 AND 2880),
  user_daily_cap         integer NOT NULL DEFAULT 3  CHECK (user_daily_cap BETWEEN 0 AND 100),
  user_monthly_cap       integer NOT NULL DEFAULT 30 CHECK (user_monthly_cap BETWEEN 0 AND 3000),
  -- Once this many mails have gone out in 24 hours, only account mail goes.
  global_daily_cap       integer NOT NULL DEFAULT 80 CHECK (global_daily_cap BETWEEN 0 AND 1000000),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  updated_by             uuid
);
INSERT INTO public.email_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
ALTER TABLE public.email_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.email_outbox (
  id              bigserial PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notification_id uuid REFERENCES public.notifications(id) ON DELETE CASCADE,
  template        text NOT NULL,
  category        text NOT NULL,
  data            jsonb NOT NULL DEFAULT '{}'::jsonb,
  title           text NOT NULL,
  link            text,
  dedupe_key      text UNIQUE,
  send_after      timestamptz NOT NULL,
  claimed_at      timestamptz,
  attempts        integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_outbox_due_idx ON public.email_outbox (send_after);
CREATE INDEX IF NOT EXISTS email_outbox_user_idx ON public.email_outbox (user_id);
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.email_deliveries ADD COLUMN IF NOT EXISTS subject text;
CREATE INDEX IF NOT EXISTS email_deliveries_created_idx ON public.email_deliveries (created_at DESC);

-- Claim everything waiting for people who have at least one item due, so their
-- items can go as one mail. The lock keeps two replicas from splitting a
-- person's items between them.
CREATE OR REPLACE FUNCTION public.claim_email_outbox(p_users integer DEFAULT 25)
RETURNS SETOF public.email_outbox
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('claim_email_outbox'));
  -- Three tries, then give up rather than loop on a row that keeps crashing.
  DELETE FROM email_outbox
   WHERE attempts >= 3 AND claimed_at < now() - interval '15 minutes';
  RETURN QUERY
  WITH due AS (
    SELECT user_id FROM email_outbox
     WHERE send_after <= now()
       AND (claimed_at IS NULL OR claimed_at < now() - interval '15 minutes')
     GROUP BY user_id
     ORDER BY min(send_after)
     LIMIT p_users
  )
  UPDATE email_outbox o
     SET claimed_at = now(), attempts = o.attempts + 1
   WHERE o.user_id IN (SELECT user_id FROM due)
     AND (o.claimed_at IS NULL OR o.claimed_at < now() - interval '15 minutes')
  RETURNING o.*;
END $$;

-- Which of these queued items has the person already seen: the notification is
-- read, or they have been in the app since it was written.
CREATE OR REPLACE FUNCTION public.email_outbox_seen(p_ids bigint[])
RETURNS TABLE (id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id
    FROM email_outbox o
    LEFT JOIN notifications n ON n.id = o.notification_id
   WHERE o.id = ANY (p_ids)
     AND (
       n.read_at IS NOT NULL
       OR EXISTS (SELECT 1 FROM user_daily_activity a
                   WHERE a.user_id = o.user_id AND a.last_seen_at > o.created_at)
       OR EXISTS (SELECT 1 FROM profiles p
                   WHERE p.id = o.user_id AND p.last_active_at > o.created_at)
     );
$$;

-- ── Reporting ───────────────────────────────────────────────────────────────
-- "Sent" means Resend accepted it; the webhook later moves the row to
-- delivered, bounced or complained, so all four count as sent. Days are IST.

CREATE OR REPLACE FUNCTION public.admin_email_stats(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH bounds AS (
    SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date - (greatest(p_days, 1) - 1)) AS first_day
  ),
  d AS (
    SELECT e.*,
           (e.created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
           e.status IN ('sent','delivered','bounced','complained') AS was_sent
      FROM email_deliveries e, bounds b
     WHERE e.created_at >= (b.first_day::timestamp AT TIME ZONE 'Asia/Kolkata')
  ),
  totals AS (
    SELECT count(*) FILTER (WHERE was_sent)                 AS sent,
           count(*) FILTER (WHERE status = 'delivered')     AS delivered,
           count(*) FILTER (WHERE status = 'bounced')       AS bounced,
           count(*) FILTER (WHERE status = 'complained')    AS complained,
           count(*) FILTER (WHERE status = 'failed')        AS failed,
           count(*) FILTER (WHERE status = 'skipped')       AS skipped,
           count(DISTINCT user_id) FILTER (WHERE was_sent)  AS recipients
      FROM d
  )
  SELECT jsonb_build_object(
    'totals', (SELECT to_jsonb(totals) FROM totals),
    'sent_last_24h', (SELECT count(*) FROM email_deliveries
                       WHERE created_at > now() - interval '24 hours'
                         AND status IN ('sent','delivered','bounced','complained')),
    'queued', (SELECT count(*) FROM email_outbox),
    'daily', COALESCE((
      SELECT jsonb_agg(x ORDER BY x.day) FROM (
        SELECT g::date AS day,
               count(d.id) FILTER (WHERE d.was_sent) AS sent,
               count(d.id) FILTER (WHERE d.status IN ('bounced','complained','failed')) AS problems,
               count(d.id) FILTER (WHERE d.status = 'skipped') AS skipped
          FROM bounds b
          CROSS JOIN generate_series(b.first_day, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') g
          LEFT JOIN d ON d.day = g::date
         GROUP BY g
      ) x), '[]'::jsonb),
    'templates', COALESCE((
      SELECT jsonb_agg(x ORDER BY x.sent DESC, x.skipped DESC) FROM (
        SELECT template, category,
               count(*) FILTER (WHERE was_sent) AS sent,
               count(*) FILTER (WHERE status = 'delivered') AS delivered,
               count(*) FILTER (WHERE status IN ('bounced','complained')) AS bounced,
               count(*) FILTER (WHERE status = 'failed') AS failed,
               count(*) FILTER (WHERE status = 'skipped') AS skipped
          FROM d GROUP BY template, category
      ) x), '[]'::jsonb),
    'skip_reasons', COALESCE((
      SELECT jsonb_agg(x ORDER BY x.count DESC) FROM (
        SELECT COALESCE(error, 'unknown') AS reason, count(*) AS count
          FROM d WHERE status = 'skipped' GROUP BY 1
      ) x), '[]'::jsonb),
    'top_recipients', COALESCE((
      SELECT jsonb_agg(x ORDER BY x.sent DESC) FROM (
        SELECT d.user_id, p.name, d.to_email AS email,
               count(*) FILTER (WHERE d.was_sent) AS sent,
               count(*) FILTER (WHERE d.status = 'skipped') AS skipped
          FROM d LEFT JOIN profiles p ON p.id = d.user_id
         GROUP BY d.user_id, p.name, d.to_email
         ORDER BY 4 DESC
         LIMIT 15
      ) x), '[]'::jsonb),
    'suppressed', COALESCE((
      SELECT jsonb_agg(x ORDER BY x.created_at DESC) FROM (
        SELECT email, reason, detail, created_at FROM email_suppressions
         ORDER BY created_at DESC LIMIT 25
      ) x), '[]'::jsonb),
    'suppressed_total', (SELECT count(*) FROM email_suppressions)
  );
$$;

-- One person's mail, found by part of their address or name.
CREATE OR REPLACE FUNCTION public.admin_email_search(p_query text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH q AS (
    SELECT '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS pat
  ),
  hits AS (
    SELECT e.* FROM email_deliveries e
      LEFT JOIN profiles p ON p.id = e.user_id, q
     WHERE length(btrim(p_query)) >= 2
       AND (e.to_email ILIKE q.pat OR p.name ILIKE q.pat)
  )
  SELECT jsonb_build_object(
    'people', COALESCE((
      SELECT jsonb_agg(x ORDER BY x.all_time DESC) FROM (
        SELECT h.to_email AS email, max(p.name) AS name,
               count(*) FILTER (WHERE h.status IN ('sent','delivered','bounced','complained')) AS all_time,
               count(*) FILTER (WHERE h.status IN ('sent','delivered','bounced','complained')
                                  AND h.created_at > now() - interval '30 days') AS last_30d,
               count(*) FILTER (WHERE h.status IN ('sent','delivered','bounced','complained')
                                  AND h.created_at > now() - interval '24 hours') AS last_24h,
               count(*) FILTER (WHERE h.status = 'skipped') AS skipped
          FROM hits h LEFT JOIN profiles p ON p.id = h.user_id
         GROUP BY h.to_email
         ORDER BY 3 DESC
         LIMIT 20
      ) x), '[]'::jsonb),
    'emails', COALESCE((
      SELECT jsonb_agg(x ORDER BY x.created_at DESC) FROM (
        SELECT id, to_email, template, category, status, subject, error, created_at
          FROM hits ORDER BY created_at DESC LIMIT 100
      ) x), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.claim_email_outbox(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.email_outbox_seen(bigint[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_email_stats(integer)  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_email_search(text)    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_outbox(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.email_outbox_seen(bigint[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_email_stats(integer)  TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_email_search(text)    TO service_role;
