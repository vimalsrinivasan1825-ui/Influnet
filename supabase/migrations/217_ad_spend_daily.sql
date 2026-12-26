-- 217: "Spent on ads" day by day — new accounts, money spent, cost per new
-- account (CPR) and where the new accounts are from.
--
-- One row per IST day in the range, newest first, including days with nothing
-- on them. Test accounts are not counted. The money is the day's total of the
-- typed-in entries (211); `entry_id` is set only when a single entry makes up
-- the day, because that is the only case the table can edit in place.
CREATE OR REPLACE FUNCTION public.admin_ad_daily_report(p_from DATE, p_to DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today  DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_from   DATE := coalesce(p_from, v_today - 29);
  v_to     DATE := least(coalesce(p_to, v_today), v_today);
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('ad_spend', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_to - v_from > 367 THEN RAISE EXCEPTION 'range too large'; END IF;

  WITH people AS (
    SELECT (p.created_at AT TIME ZONE 'Asia/Kolkata')::DATE AS d,
           lower(btrim(coalesce(
             (SELECT nullif(btrim(i.state), '') FROM public.influencer_profiles i WHERE i.user_id = p.id LIMIT 1),
             (SELECT nullif(btrim(b.state), '') FROM public.business_profiles b WHERE b.user_id = p.id LIMIT 1),
             ''))) AS st
    FROM public.profiles p
    WHERE p.role::TEXT <> 'admin' AND NOT p.is_test_user
      AND p.created_at >= (v_from::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND p.created_at < ((v_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
  ),
  joined AS (
    SELECT d, count(*) AS n,
           count(*) FILTER (WHERE st = 'tamil nadu') AS tn,
           count(*) FILTER (WHERE st = 'kerala') AS kl,
           count(*) FILTER (WHERE st = 'karnataka') AS ka,
           count(*) FILTER (WHERE st IN ('andhra pradesh', 'telangana')) AS apts
    FROM people GROUP BY d
  ),
  spent AS (
    SELECT spent_on AS d, sum(amount_paise)::BIGINT AS paise, count(*) AS entries,
           CASE WHEN count(*) = 1 THEN (array_agg(id))[1] END AS entry_id
    FROM public.ad_spend WHERE spent_on BETWEEN v_from AND v_to GROUP BY spent_on
  ),
  days AS (
    SELECT g::DATE AS d, coalesce(j.n, 0) AS n, s.paise, coalesce(s.entries, 0) AS entries, s.entry_id,
           coalesce(j.tn, 0) AS tn, coalesce(j.kl, 0) AS kl, coalesce(j.ka, 0) AS ka, coalesce(j.apts, 0) AS apts
    FROM generate_series(v_from::timestamp, v_to::timestamp, INTERVAL '1 day') g
    LEFT JOIN joined j ON j.d = g::DATE
    LEFT JOIN spent s ON s.d = g::DATE
  )
  SELECT jsonb_build_object(
    -- Where the month tabs begin.
    'first_day', to_char(least(
      (SELECT min((created_at AT TIME ZONE 'Asia/Kolkata')::DATE) FROM public.profiles
        WHERE role::TEXT <> 'admin' AND NOT is_test_user),
      (SELECT min(spent_on) FROM public.ad_spend)), 'YYYY-MM-DD'),
    'totals', (SELECT jsonb_build_object(
      'new_users', coalesce(sum(n), 0), 'spend_paise', coalesce(sum(paise), 0),
      'cpr_paise', round(sum(paise) / nullif(sum(n), 0)),
      'tamil_nadu', coalesce(sum(tn), 0), 'kerala', coalesce(sum(kl), 0), 'karnataka', coalesce(sum(ka), 0),
      'andhra_telangana', coalesce(sum(apts), 0), 'others', coalesce(sum(n - tn - kl - ka - apts), 0)) FROM days),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'day', to_char(d, 'YYYY-MM-DD'), 'new_users', n, 'spend_paise', paise, 'entries', entries, 'entry_id', entry_id,
      'cpr_paise', round(paise::NUMERIC / nullif(n, 0)),
      'tamil_nadu', tn, 'kerala', kl, 'karnataka', ka, 'andhra_telangana', apts,
      'others', n - tn - kl - ka - apts) ORDER BY d DESC) FROM days), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_ad_daily_report(DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ad_daily_report(DATE, DATE) TO authenticated;
