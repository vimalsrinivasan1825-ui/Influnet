-- 297: reminders can go to a share of real people first.
--
-- The owner, 2027-01-01: about 5% first, look at the results, then the rest.
--
--   * nudge_settings.share_percent: how many of every 100 real people get reminders. The
--     rest are written down in nudge_held, as the "get nothing" group always was, so the
--     console compares the two.
--   * notify_people() now says which past rows were only written down. Nobody ignored a
--     message they never got, so pickNudge() leaves those out once the person is let in.
--
-- An older copy of the server does not know the share and would send to everyone: set the
-- main switch to test accounts before going back to one.

ALTER TABLE public.nudge_settings
  ADD COLUMN IF NOT EXISTS share_percent SMALLINT NOT NULL DEFAULT 100 CHECK (share_percent BETWEEN 0 AND 100);

-- An earlier file may have left its own in this session (it stopped the release of 2026-12-31).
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

-- Both halves of the union change together: each step has to be a function that works.
SELECT pg_temp.change('notify_people', $f$coalesce(l.opened_at, l.returned_at, l.acted_at) IS NOT NULL AS answered FROM public.nudge_log l WHERE l.user_id = p.id AND l.day > p.today - 60
                        UNION ALL SELECT l.reason, l.subject, l.day, l.sent_at, FALSE, coalesce(l.returned_at, l.acted_at) IS NOT NULL FROM$f$,
  $w$coalesce(l.opened_at, l.returned_at, l.acted_at) IS NOT NULL AS answered, FALSE AS held FROM public.nudge_log l WHERE l.user_id = p.id AND l.day > p.today - 60
                        UNION ALL SELECT l.reason, l.subject, l.day, l.sent_at, FALSE, coalesce(l.returned_at, l.acted_at) IS NOT NULL, TRUE FROM$w$);
SELECT pg_temp.change('notify_people', $f$'by_hand', h.news)$f$, $w$'by_hand', h.news, 'held', h.held)$w$);

SELECT pg_temp.change('admin_reminders_report', $f$'per_day', n.per_day,$f$, $w$'per_day', n.per_day, 'share_percent', n.share_percent,$w$);
