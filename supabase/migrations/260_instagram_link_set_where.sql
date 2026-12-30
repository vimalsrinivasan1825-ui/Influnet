-- 260: the console could not change how the link rule works.
--
-- Supabase refuses an UPDATE with no WHERE when it arrives through the API, even
-- inside a function, so instagram_link_set() (258) failed there and only there.
-- The settings table has one row; naming it is the whole change.

CREATE OR REPLACE FUNCTION public.instagram_link_set(
  p_by UUID, p_mode TEXT DEFAULT NULL, p_paid_on BOOLEAN DEFAULT NULL, p_daily_cap_usd NUMERIC DEFAULT NULL,
  p_resume BOOLEAN DEFAULT FALSE, p_grace_days INT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_was TEXT; v_user UUID;
BEGIN
  SELECT mode INTO v_was FROM public.instagram_link_settings FOR UPDATE;
  UPDATE public.instagram_link_settings SET
    mode = coalesce(p_mode, mode),
    paid_on = coalesce(p_paid_on, paid_on),
    daily_cap_usd = coalesce(p_daily_cap_usd, daily_cap_usd),
    grace_days = coalesce(p_grace_days, grace_days),
    pause_from = CASE WHEN p_mode = 'pause' THEN coalesce(pause_from, now() + INTERVAL '14 days') ELSE pause_from END,
    halted_at = CASE WHEN p_resume THEN NULL ELSE halted_at END,
    halted_reason = CASE WHEN p_resume THEN NULL ELSE halted_reason END,
    updated_by = p_by, updated_at = now()
  WHERE id;
  IF p_mode IS NULL OR p_mode = v_was THEN RETURN; END IF;
  IF v_was = 'off' THEN PERFORM public.instagram_link_fill(TRUE); END IF;
  -- Those already known to be missing are looked at first, then asked.
  IF p_mode IN ('remind', 'pause') THEN
    UPDATE public.instagram_link_status SET next_check_at = now() WHERE state IN ('missing', 'would_pause') AND paused_at IS NULL;
  END IF;
  -- Anything softer gives back what a pause took.
  IF p_mode <> 'pause' THEN
    FOR v_user IN SELECT st.user_id FROM public.instagram_link_status st WHERE st.paused_at IS NOT NULL
                     AND public.instagram_link_acts(st.user_id) <> 'pause' ORDER BY st.user_id
    LOOP PERFORM public.instagram_link_restore(v_user); END LOOP;
  END IF;
  -- A date set under other rules is worked out again.
  UPDATE public.instagram_link_status SET reminded_at = NULL, pause_on = NULL, told = NULL
   WHERE paused_at IS NULL AND reminded_at IS NOT NULL AND v_was <> p_mode;
END;
$$;
