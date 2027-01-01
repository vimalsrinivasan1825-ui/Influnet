-- 298: people chosen by name are always in the share of real people who get reminders (297).
--
-- The owner, 2027-01-01: the first 5% has to hold people they know and the creators with
-- the most followers, so they can be asked about it.

ALTER TABLE public.nudge_settings
  ADD COLUMN IF NOT EXISTS chosen UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(chosen) <= 200);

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

SELECT pg_temp.change('admin_reminders_report', $f$'share_percent', n.share_percent,$f$, $w$'share_percent', n.share_percent, 'chosen', to_jsonb(n.chosen),$w$);
