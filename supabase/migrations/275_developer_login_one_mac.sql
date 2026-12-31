-- 275: the developer login (the console owner, 266 and 272) opens on one Mac only.
--
-- The password is not enough, and neither is an authenticator code: once a Mac is
-- registered, each sign-in has to be opened with that Mac's fingerprint. The key
-- never leaves the Mac's own chip, so there is nothing to copy to another computer.
--
--   owner_devices     the one Mac. Its PUBLIC key: useless to whoever reads it.
--   owner_unlocks     which sign-ins were opened with it, and until when.
--   owner_challenges  the question a fingerprint answers. Used once, 5 minutes.
--
-- Until a Mac is registered the authenticator code is needed, as before, and it only
-- leads to the registering screen (withAdmin). A lost Mac is removed with
-- scripts/create-admin.mjs --forget-mac, by someone who holds the service key.

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.owner_devices (
  user_id       UUID PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key    TEXT NOT NULL,
  counter       BIGINT NOT NULL DEFAULT 0,
  name          TEXT NOT NULL CHECK (char_length(name) <= 80),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at  TIMESTAMPTZ
);
CREATE TABLE public.owner_unlocks (
  session_id    UUID PRIMARY KEY,
  user_id       UUID NOT NULL REFERENCES public.owner_devices (user_id) ON DELETE CASCADE,
  opened_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL
);
CREATE TABLE public.owner_challenges (
  session_id    UUID PRIMARY KEY,
  user_id       UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('register', 'open')),
  challenge     TEXT NOT NULL,
  expires_at    TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '5 minutes'
);
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['owner_devices', 'owner_unlocks', 'owner_challenges'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Is there a Mac, and is this sign-in open? The service key only.
CREATE FUNCTION public.owner_door(p_user UUID, p_session UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'mac', EXISTS (SELECT 1 FROM public.owner_devices d WHERE d.user_id = p_user),
    'open', EXISTS (SELECT 1 FROM public.owner_unlocks u
                     WHERE u.session_id = p_session AND u.user_id = p_user AND u.expires_at > now()),
    'opened_at', (SELECT u.opened_at FROM public.owner_unlocks u
                   WHERE u.session_id = p_session AND u.user_id = p_user AND u.expires_at > now()));
$$;
REVOKE ALL ON FUNCTION public.owner_door(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_door(UUID, UUID) TO service_role;

-- As in 272. Changed: once the owner has a Mac, only a sign-in opened with it counts.
-- A real token always carries session_id. The one without is mcp_report() (265), which
-- sets its own claims inside the database, after checking the connection.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.role = 'admin'
       AND NOT EXISTS (
         SELECT 1 FROM public.admin_members m
          WHERE m.user_id = p.id AND m.disabled_at IS NOT NULL
       )
       AND CASE
         WHEN EXISTS (SELECT 1 FROM public.console_owner o JOIN public.owner_devices d ON d.user_id = o.user_id
                       WHERE o.user_id = p.id) THEN
           CASE WHEN nullif(auth.jwt() ->> 'session_id', '') IS NULL
             THEN coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
             ELSE EXISTS (SELECT 1 FROM public.owner_unlocks u
                           WHERE u.session_id = (auth.jwt() ->> 'session_id')::uuid
                             AND u.user_id = p.id AND u.expires_at > now())
           END
         ELSE coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
           OR (NOT EXISTS (
                 SELECT 1 FROM auth.mfa_factors f
                  WHERE f.user_id = p.id AND f.status = 'verified')
               AND NOT EXISTS (SELECT 1 FROM public.console_owner o WHERE o.user_id = p.id))
       END
       AND (
         nullif(auth.jwt() ->> 'session_id', '') IS NULL
         OR EXISTS (
           SELECT 1 FROM auth.sessions s
            WHERE s.id = (auth.jwt() ->> 'session_id')::uuid AND s.user_id = p.id
         )
       )
  );
$$;

-- Hidden from every other admin's audit log by name too (272).
CREATE OR REPLACE FUNCTION app_private.owner_action(p_action TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT p_action LIKE 'mcp\_%' OR p_action LIKE 'scheduled\_job\_%' OR p_action LIKE 'developer\_%'
      OR p_action IN ('console_owner_set', 'admin_sessions_ended', 'service_plan_changed',
                      'email_test_sent', 'email_settings_changed', 'issue_created', 'issue_updated', 'issue_deleted');
$$;
