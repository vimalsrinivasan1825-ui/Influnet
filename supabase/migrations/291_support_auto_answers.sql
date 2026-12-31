-- 291: Influnet Support answers simple questions by itself (packages/core/src/support-auto.ts).
--
--   ticket_messages.auto_key    which known answer this message is. Null: a person wrote it.
--   support_tickets.auto_state  what became of it:
--       answered  an automatic answer was given, and the person has not come back
--       helped    they said it helped, so the ticket is solved
--       person    they need a person. Only these, and tickets that were never
--                 answered automatically (null), are work for the team.
--
-- The trigger of 098 already does the rest: an automatic answer comes "from the
-- team", so the ticket stops waiting; the next message opens it again.

ALTER TABLE public.ticket_messages ADD COLUMN IF NOT EXISTS auto_key TEXT
  CHECK (auto_key IS NULL OR (from_admin AND NOT internal AND char_length(auto_key) <= 40));
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS auto_state TEXT
  CHECK (auto_state IS NULL OR auto_state IN ('answered', 'helped', 'person'));

-- 272 gives `authenticated` these two tables column by column. The chat reads both
-- columns with the person's own login, and one missing grant fails the whole chat.
GRANT SELECT (auto_key) ON public.ticket_messages TO authenticated;
GRANT SELECT (auto_state) ON public.support_tickets TO authenticated;

CREATE INDEX IF NOT EXISTS support_tickets_auto_idx ON public.support_tickets (last_message_at DESC) WHERE auto_state IN ('answered', 'helped');

COMMENT ON COLUMN public.support_tickets.auto_state IS
  'answered / helped: handled by an automatic answer. person or null: for the team. See migration 291.';

-- Off switch, like phone_website (241): no row means ON. With it off, every message
-- goes to a person, as before.
ALTER TABLE public.feature_flags DROP CONSTRAINT IF EXISTS feature_flags_key_known;
ALTER TABLE public.feature_flags ADD CONSTRAINT feature_flags_key_known CHECK (key IN (
  'phone_otp', 'notify_emails', 'subscriptions', 'ownership_gate', 'short_signup',
  'vendor_apify', 'vendor_hikerapi', 'vendor_razorpay', 'vendor_stream', 'vendor_resend', 'vendor_expo_push', 'phone_website',
  'support_auto'));

-- How the automatic answers do, for Admin > Support inbox.
CREATE OR REPLACE FUNCTION public.admin_support_auto_stats()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.admin_has_permission('support', 'view') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN (
    SELECT jsonb_build_object(
      'answered', count(*) FILTER (WHERE t.auto_state IS NOT NULL AND has.answer),
      'helped',   count(*) FILTER (WHERE t.auto_state = 'helped'),
      'person',   count(*) FILTER (WHERE t.auto_state = 'person' AND has.answer),
      'top', (SELECT coalesce(jsonb_agg(x ORDER BY x.n DESC), '[]'::jsonb) FROM (
                SELECT m.auto_key AS key, count(*) AS n FROM public.ticket_messages m
                 WHERE m.auto_key IS NOT NULL AND m.created_at > now() - INTERVAL '30 days'
                 GROUP BY 1 ORDER BY 2 DESC LIMIT 5) x))
      FROM public.support_tickets t
      CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM public.ticket_messages m WHERE m.ticket_id = t.id AND m.auto_key IS NOT NULL) AS answer) has
     WHERE t.created_at > now() - INTERVAL '30 days');
END;
$$;
REVOKE ALL ON FUNCTION public.admin_support_auto_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_support_auto_stats() TO authenticated, service_role;
