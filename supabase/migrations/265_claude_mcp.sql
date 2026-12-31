-- Migration 265: Claude reads Influnet through MCP (/api/mcp)
--
-- What this adds, and the promise each part keeps:
--
--   mcp_settings         one switch, OFF until a super admin turns it on. Read on
--                        every request, so OFF works at once, not in 45 seconds.
--   mcp_connections      one row per Claude that was allowed in. Ending it ends
--                        its tokens.
--   mcp_codes/_tokens    our own sign-in tokens, stored only as SHA-256. They are
--                        NOT Supabase tokens: they open /api/mcp and nothing else.
--   mcp_action_requests  what Claude asks to change. Claude can only add a
--                        'pending' row. A person approves it in the console, and it
--                        then runs with THAT person's own sign-in.
--   mcp_report()         runs one listed admin report as the super admin, in a
--                        read-only transaction.
--   mcp_query()          runs a SELECT as the role mcp_reader, which can read only
--                        the columns granted below and can write nothing.
--
-- Everything here is for the service role only.

SET LOCAL client_min_messages = warning;
-- This touches the rights of every table. Rather give up and be run again than
-- make the live app wait behind it.
SET LOCAL lock_timeout = '5s';

-- ── Tables ───────────────────────────────────────────────────────────────────
CREATE TABLE public.mcp_settings (
  id         BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  enabled    BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.mcp_settings (id) VALUES (true);

CREATE TABLE public.mcp_connections (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  app          TEXT NOT NULL CHECK (app IN ('claude', 'this_computer')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  -- However often it is refreshed, a connection has to be approved again after this.
  expires_at   TIMESTAMPTZ NOT NULL DEFAULT now() + interval '90 days',
  ended_at     TIMESTAMPTZ,
  ended_reason TEXT CHECK (ended_reason IN ('removed', 'token_reused', 'code_reused'))
);
CREATE INDEX mcp_connections_user_idx ON public.mcp_connections (user_id, created_at DESC);

CREATE TABLE public.mcp_codes (
  code_hash      TEXT PRIMARY KEY,
  user_id        UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  app            TEXT NOT NULL,
  expires_at     TIMESTAMPTZ NOT NULL DEFAULT now() + interval '60 seconds',
  used_at        TIMESTAMPTZ,
  connection_id  UUID REFERENCES public.mcp_connections (id) ON DELETE CASCADE
);

CREATE TABLE public.mcp_tokens (
  token_hash    TEXT PRIMARY KEY,
  connection_id UUID NOT NULL REFERENCES public.mcp_connections (id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
  expires_at    TIMESTAMPTZ NOT NULL,
  used_at       TIMESTAMPTZ
);
CREATE INDEX mcp_tokens_connection_idx ON public.mcp_tokens (connection_id);

CREATE TABLE public.mcp_action_requests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id UUID REFERENCES public.mcp_connections (id) ON DELETE SET NULL,
  user_id       UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  action        TEXT NOT NULL,
  params        JSONB NOT NULL,
  reason        TEXT NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 1000),
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'running', 'done', 'failed', 'declined')),
  result        TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL DEFAULT now() + interval '24 hours',
  decided_at    TIMESTAMPTZ
);
CREATE INDEX mcp_action_requests_user_idx ON public.mcp_action_requests (user_id, created_at DESC);

-- What Claude asked for never changes after it was asked: the person approves
-- exactly what they were shown.
CREATE FUNCTION public.mcp_action_is_fixed()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (NEW.action, NEW.params, NEW.reason, NEW.user_id, NEW.created_at, NEW.expires_at)
     IS DISTINCT FROM (OLD.action, OLD.params, OLD.reason, OLD.user_id, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'mcp_action_is_fixed';
  END IF;
  IF OLD.status IN ('done', 'failed', 'declined') OR (OLD.status = 'running' AND NEW.status IN ('pending', 'declined')) THEN
    RAISE EXCEPTION 'mcp_action_already_decided';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mcp_action_is_fixed BEFORE UPDATE ON public.mcp_action_requests
  FOR EACH ROW EXECUTE FUNCTION public.mcp_action_is_fixed();

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['mcp_settings', 'mcp_connections', 'mcp_codes', 'mcp_tokens', 'mcp_action_requests'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- ── Who may use it ───────────────────────────────────────────────────────────
-- A super admin with an authenticator app, not banned. Asked on every request.
CREATE FUNCTION public.mcp_person_ok(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (SELECT s.enabled FROM public.mcp_settings s)
     AND EXISTS (
       SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id = p.id
        WHERE p.id = p_user AND p.role = 'admin' AND p.is_super_admin
          AND (u.banned_until IS NULL OR u.banned_until < now()))
     AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p_user AND f.status = 'verified');
$$;

-- ── Sign-in ──────────────────────────────────────────────────────────────────
CREATE FUNCTION public.mcp_issue(p_connection UUID, p_access TEXT, p_refresh TEXT)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.mcp_tokens (token_hash, connection_id, kind, expires_at)
  SELECT v.hash, c.id, v.kind, least(c.expires_at, now() + v.life)
    FROM public.mcp_connections c,
         (VALUES (p_access, 'access', interval '1 hour'), (p_refresh, 'refresh', interval '30 days')) v(hash, kind, life)
   WHERE c.id = p_connection;
$$;

-- Swap a one-time code for tokens. Row locks make "one time" true even when two
-- requests arrive together. A code offered twice was seen by somebody else, so
-- whatever it opened is ended.
CREATE FUNCTION public.mcp_redeem_code(p_code TEXT, p_challenge TEXT, p_redirect TEXT, p_access TEXT, p_refresh TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c    public.mcp_codes;
  conn UUID;
BEGIN
  SELECT * INTO c FROM public.mcp_codes WHERE code_hash = p_code FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF c.used_at IS NOT NULL THEN
    UPDATE public.mcp_connections SET ended_at = now(), ended_reason = 'code_reused'
     WHERE id = c.connection_id AND ended_at IS NULL;
    RETURN false;
  END IF;
  -- One try only: a wrong verifier burns the code.
  UPDATE public.mcp_codes SET used_at = now() WHERE code_hash = p_code;
  IF c.expires_at < now() OR c.code_challenge <> p_challenge OR c.redirect_uri <> p_redirect
     OR NOT public.mcp_person_ok(c.user_id) THEN
    RETURN false;
  END IF;
  INSERT INTO public.mcp_connections (user_id, app) VALUES (c.user_id, c.app) RETURNING id INTO conn;
  UPDATE public.mcp_codes SET connection_id = conn WHERE code_hash = p_code;
  PERFORM public.mcp_issue(conn, p_access, p_refresh);
  DELETE FROM public.mcp_codes WHERE expires_at < now() - interval '1 day';
  RETURN true;
END;
$$;

-- Each refresh token works once. Offered again later, two parties hold it, and we
-- cannot tell which one is Claude: end the connection. Within 30 seconds it is
-- Claude repeating a request whose answer was lost, so it is only refused.
CREATE FUNCTION public.mcp_refresh(p_token TEXT, p_access TEXT, p_refresh TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t public.mcp_tokens;
  c public.mcp_connections;
BEGIN
  SELECT * INTO t FROM public.mcp_tokens WHERE token_hash = p_token AND kind = 'refresh' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO c FROM public.mcp_connections WHERE id = t.connection_id FOR UPDATE;
  IF t.used_at IS NOT NULL THEN
    IF t.used_at < now() - interval '30 seconds' THEN
      UPDATE public.mcp_connections SET ended_at = now(), ended_reason = 'token_reused'
       WHERE id = c.id AND ended_at IS NULL;
    END IF;
    RETURN false;
  END IF;
  IF t.expires_at < now() OR c.ended_at IS NOT NULL OR c.expires_at < now() OR NOT public.mcp_person_ok(c.user_id) THEN
    RETURN false;
  END IF;
  UPDATE public.mcp_tokens SET used_at = now() WHERE token_hash = p_token;
  DELETE FROM public.mcp_tokens WHERE connection_id = c.id AND kind = 'access' AND expires_at < now();
  PERFORM public.mcp_issue(c.id, p_access, p_refresh);
  RETURN true;
END;
$$;

-- Who an access token belongs to right now, or no row.
CREATE FUNCTION public.mcp_who(p_token TEXT)
RETURNS TABLE (connection_id UUID, user_id UUID, email TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_conn UUID;
  v_user UUID;
BEGIN
  SELECT c.id, c.user_id INTO v_conn, v_user
    FROM public.mcp_tokens t JOIN public.mcp_connections c ON c.id = t.connection_id
   WHERE t.token_hash = p_token AND t.kind = 'access' AND t.expires_at > now()
     AND c.ended_at IS NULL AND c.expires_at > now();
  IF v_conn IS NULL OR NOT public.mcp_person_ok(v_user) THEN RETURN; END IF;
  UPDATE public.mcp_connections SET last_used_at = now()
   WHERE id = v_conn AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute');
  RETURN QUERY SELECT v_conn, v_user, p.email::TEXT FROM public.profiles p WHERE p.id = v_user;
END;
$$;

-- ── Reading: the console's own reports ───────────────────────────────────────
-- The admin_* reports ask auth.uid() who is calling. The MCP has no Supabase
-- token (on purpose), so this states the person for one transaction, makes that
-- transaction read-only, and then calls one report from a fixed list.
CREATE FUNCTION public.mcp_report(p_user UUID, p_name TEXT, p_args JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  fn    pg_proc;
  names TEXT[];
  args  TEXT := '';
  k     TEXT;
  i     INT;
  res   JSONB;
BEGIN
  IF NOT public.mcp_person_ok(p_user) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF NOT (p_name = ANY (ARRAY[
    'admin_account_access', 'admin_ad_daily_report', 'admin_ad_spend_report', 'admin_app_activity',
    'admin_app_cards_report', 'admin_broadcast_detail', 'admin_broadcasts', 'admin_calls_report',
    'admin_crm_leads', 'admin_customer_tracking', 'admin_daily_metrics', 'admin_daily_people',
    'admin_deleted_accounts', 'admin_early_access_report', 'admin_engagement',
    'admin_event_registrations_report', 'admin_first_collab_history', 'admin_first_collab_people',
    'admin_first_collab_report', 'admin_founder_dashboard', 'admin_get_user_activity',
    'admin_get_user_journey', 'admin_get_user_signins', 'admin_incomplete_signups',
    'admin_instagram_link_report', 'admin_level_up_history', 'admin_level_up_report',
    'admin_manual_payments_report', 'admin_marketplace', 'admin_otp_logs', 'admin_payments_ledger',
    'admin_pro_subscribers', 'admin_product_analytics', 'admin_push_device_stats',
    'admin_search_analytics', 'admin_user_stats',
    'get_admin_engagement_stats', 'get_admin_funnel', 'get_admin_growth_series',
    'get_admin_support_stats', 'get_platform_activity', 'get_platform_pulse'
  ])) THEN
    RAISE EXCEPTION 'mcp_report: % is not on the list', p_name USING ERRCODE = '42501';
  END IF;
  SELECT p.* INTO STRICT fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = p_name;

  names := fn.proargnames[1:fn.pronargs];
  FOR k IN SELECT jsonb_object_keys(coalesce(p_args, '{}'::jsonb)) LOOP
    i := array_position(names, k);
    IF i IS NULL THEN RAISE EXCEPTION 'mcp_report: unknown argument %', k USING ERRCODE = '22023'; END IF;
    -- k and the type come from the catalog; the value only ever travels as $1.
    args := args || CASE WHEN args = '' THEN '' ELSE ', ' END
         || format('%I := ($1 ->> %L)::%s', k, k, format_type((fn.proargtypes::oid[])[i - 1], NULL));
  END LOOP;

  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  PERFORM set_config('transaction_read_only', 'on', true);
  IF fn.proretset THEN
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(r)), ''[]''::jsonb) FROM public.%I(%s) r', p_name, args) INTO res USING p_args;
  ELSE
    EXECUTE format('SELECT to_jsonb(public.%I(%s))', p_name, args) INTO res USING p_args;
  END IF;
  RETURN res;
END;
$$;

-- ── Reading: questions the reports do not answer ─────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_reader') THEN
    CREATE ROLE mcp_reader NOLOGIN NOINHERIT;
  END IF;
  EXECUTE format('GRANT mcp_reader TO %I', current_user);
END $$;
GRANT USAGE ON SCHEMA public TO mcp_reader;

-- Lets mcp_reader read every column that is not private. Private is decided by
-- name, and whole tables of messages, codes and tokens are left out. A table or
-- column added later stays closed until a migration calls this again.
CREATE FUNCTION public.mcp_reader_sync()
RETURNS VOID LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  t    RECORD;
  cols TEXT;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM mcp_reader', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS mcp_reader_select ON public.%I', t.relname);
    CONTINUE WHEN t.relname ~ '^mcp_|(^|_)(messages?|otps?|tokens?|codes?|secrets?|pending_registrations?|outbox|webhooks?|webhook_events?|payment_details|collaborator_contacts)($|_)|phone_verif';
    SELECT string_agg(format('%I', a.attname), ', ' ORDER BY a.attnum) INTO cols
      FROM pg_attribute a
     WHERE a.attrelid = format('public.%I', t.relname)::regclass AND a.attnum > 0 AND NOT a.attisdropped
       AND (
         -- "When was the email verified" is a date, not an email.
         a.atttypid IN ('boolean'::regtype, 'timestamptz'::regtype, 'date'::regtype, 'integer'::regtype, 'bigint'::regtype, 'numeric'::regtype)
         OR a.attname IN ('stage_key', 'flow_key', 'error_code', 'reason_code', 'last_message_sender_id')
         OR (t.relname, a.attname) IN (('feature_flags', 'key'), ('page_designs', 'key'))
         OR a.attname !~ '(^|_)(e?mails?|phones?|mobile|whatsapp|address|pincode|pin|dob|birth|gst|gstin|pan|aadhaar|upi|iban|ifsc|bank|account_number|ip|identity|share_id|user_agent|device|push|token|secret|password|otp|code|key|hash|signature|body|message|payload|raw|metadata|receipt|url|path|meeting_link|public_id)($|_|s$)|contact|search_vector'
       );
    CONTINUE WHEN cols IS NULL;
    EXECUTE format('GRANT SELECT (%s) ON public.%I TO mcp_reader', cols, t.relname);
    EXECUTE format('CREATE POLICY mcp_reader_select ON public.%I FOR SELECT TO mcp_reader USING (true)', t.relname);
  END LOOP;
END;
$$;
SELECT public.mcp_reader_sync();

-- One SELECT, as mcp_reader, read-only, at most 200 rows. A cursor accepts a
-- single query and no more. lib/mcp/sql.ts checks the text first and allows only
-- listed functions: this role can still call what PUBLIC can, so call mcp_query
-- from there and nowhere else. The 8 second limit is the API's own (authenticator).
GRANT CREATE ON SCHEMA public TO mcp_reader;
CREATE FUNCTION public.mcp_query(p_sql TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cur  REFCURSOR;
  r    RECORD;
  rows JSONB[] := '{}';
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('transaction_read_only', 'on', true);
  OPEN cur NO SCROLL FOR EXECUTE p_sql;
  LOOP
    FETCH cur INTO r;
    EXIT WHEN NOT FOUND OR coalesce(array_length(rows, 1), 0) >= 201;
    rows := rows || to_jsonb(r);
  END LOOP;
  CLOSE cur;
  RETURN jsonb_build_object('rows', to_jsonb(rows[1:200]), 'more', coalesce(array_length(rows, 1), 0) > 200);
END;
$$;
ALTER FUNCTION public.mcp_query(TEXT) OWNER TO mcp_reader;
REVOKE CREATE ON SCHEMA public FROM mcp_reader;

-- Tables and columns mcp_query can read, for Claude to look up first.
CREATE FUNCTION public.mcp_tables()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_object_agg(x.relname, x.cols), '{}'::jsonb) FROM (
    SELECT c.relname, jsonb_agg(a.attname || ' ' || format_type(a.atttypid, NULL) ORDER BY a.attnum) AS cols
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
       AND has_column_privilege('mcp_reader', c.oid, a.attnum, 'SELECT')
     GROUP BY c.relname) x;
$$;

DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname ~ '^mcp_' LOOP
    -- mcp_query belongs to mcp_reader, so its rights are changed as that role.
    IF f.proname = 'mcp_query' THEN SET LOCAL ROLE mcp_reader; END IF;
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    IF f.proname IN ('mcp_redeem_code', 'mcp_refresh', 'mcp_who', 'mcp_report', 'mcp_query', 'mcp_tables', 'mcp_person_ok') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    ELSE
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM service_role', f.sig);
    END IF;
    RESET ROLE;
  END LOOP;
END $$;
