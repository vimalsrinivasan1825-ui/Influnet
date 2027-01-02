-- 305: what became of each instant phone alert.
--
-- On 2 January 2027 a brand asked whether a creator had been told about their request.
-- Nobody could say: reminders and broadcasts keep what Google or Apple answered, an
-- instant alert (a request, a payment, a message) kept nothing when it went well.
--
-- One row for each notification that was tried on a phone. It goes with its notification.
CREATE TABLE IF NOT EXISTS public.alert_pushes (
  notification_id UUID PRIMARY KEY REFERENCES public.notifications(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Phones Expo took it for.
  phones          SMALLINT NOT NULL DEFAULT 0,
  -- [{"id": ticket, "token": phone}] until Google or Apple answers, then NULL.
  tickets         JSONB,
  delivered_at    TIMESTAMPTZ,
  -- Why no phone got it, in words for the console.
  failed          TEXT
);
CREATE INDEX IF NOT EXISTS alert_pushes_user ON public.alert_pushes (user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS alert_pushes_waiting ON public.alert_pushes (sent_at) WHERE tickets IS NOT NULL;

-- It holds phone addresses. Only our server reads it.
ALTER TABLE public.alert_pushes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.alert_pushes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.alert_pushes TO service_role;

-- A brand waiting for an answer is now told to everyone, whatever share of people gets
-- reminders (nudge-pick.ts). So it says nothing about the two groups, like the collab.
DROP FUNCTION IF EXISTS pg_temp.change(TEXT, TEXT, TEXT);
CREATE FUNCTION pg_temp.change(p_fn TEXT, p_find TEXT, p_with TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE def TEXT := pg_get_functiondef(('public.' || p_fn)::regproc);
BEGIN
  IF (length(def) - length(replace(def, p_find, ''))) <> length(p_find) THEN
    RAISE EXCEPTION '%: expected exactly one "%"', p_fn, p_find;
  END IF;
  EXECUTE replace(def, p_find, p_with);
END;
$$;
SELECT pg_temp.change('admin_reminders_report', $f$AND reason NOT LIKE 'collab%' GROUP BY user_id$f$, $w$AND reason NOT LIKE 'collab%' AND reason <> 'request' GROUP BY user_id$w$);
SELECT pg_temp.change('admin_reminders_report', $f$FROM held WHERE day BETWEEN p_from AND p_to GROUP BY user_id$f$, $w$FROM held WHERE day BETWEEN p_from AND p_to AND reason <> 'request' GROUP BY user_id$w$);
