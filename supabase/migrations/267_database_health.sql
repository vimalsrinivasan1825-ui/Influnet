-- 267: how full the database is, for the every-minute check and the morning summary.
--
-- A full free database turns read-only: nobody can sign up, chat or pay, and the
-- app cannot even save what it knows. So the size is watched long before that.
-- Numbers only: nothing about any person or any query leaves here.

-- What the plan allows, in MB. Typed in on System health like the other limits.
ALTER TABLE public.service_plans
  ADD COLUMN IF NOT EXISTS storage_limit_mb INT CHECK (storage_limit_mb > 0);

-- The free plan's limit. Never over a value somebody typed in, and not once a
-- price says the plan is a paid one.
UPDATE public.service_plans SET storage_limit_mb = 500
 WHERE key = 'supabase' AND storage_limit_mb IS NULL AND coalesce(price, 0) = 0;

-- Live was on the free plan when this was written; nothing typed in is undone.
UPDATE public.service_plans SET price = 0, currency = 'USD', cycle = 'monthly'
 WHERE key = 'supabase' AND price IS NULL;

CREATE OR REPLACE FUNCTION public.database_health()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_catalog AS $$
  SELECT jsonb_build_object(
    'size_mb', round(pg_database_size(current_database()) / 1048576.0),
    'limit_mb', (SELECT storage_limit_mb FROM service_plans WHERE key = 'supabase'),
    -- People and servers only; Postgres's own helpers do not use up the limit.
    'connections', (SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend'),
    'connections_max', current_setting('max_connections')::INT
  );
$$;

REVOKE ALL ON FUNCTION public.database_health() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.database_health() TO service_role;
