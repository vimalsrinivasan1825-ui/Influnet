-- 293: reminders go out on the hour in India.
--
-- Found by running the timer over whole days on a moved clock:
--   * "already looked at this hour" counted UTC hours, which turn at half past in India,
--     so the second reminder of a day went out at 7:30 PM instead of 7.
--   * "been away for 3 days" counted 72 hours, so it could miss that person's morning.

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

SELECT pg_temp.change('notify_people', $f$s.at >= date_trunc('hour', now())$f$,
  $w$s.at >= date_trunc('hour', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'$w$);

SELECT pg_temp.change('notify_people', $f$FROM creators p WHERE p.last_active_at < now() - INTERVAL '3 days'$f$,
  $w$FROM creators p WHERE (p.last_active_at AT TIME ZONE 'Asia/Kolkata')::DATE <= p.today - 3$w$);
