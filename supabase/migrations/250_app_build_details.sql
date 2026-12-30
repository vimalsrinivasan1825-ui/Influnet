-- Which build and which update a person's phone is running, for the admin's
-- user page. Kept on account_sessions (210) because every signed-in phone has a
-- row there; push_devices only has the ones that allowed notifications.
--
-- Reported by the app itself, so a label for support and never a decision.
-- Apart from claim_account_session() on purpose: that one can end a login, and
-- an older or failing report must never touch it.
ALTER TABLE public.account_sessions
  ADD COLUMN IF NOT EXISTS build_number      TEXT,
  ADD COLUMN IF NOT EXISTS os_version        TEXT,
  ADD COLUMN IF NOT EXISTS update_id         UUID,
  ADD COLUMN IF NOT EXISTS update_created_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS code_built_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS build_reported_at TIMESTAMPTZ;

COMMENT ON COLUMN public.account_sessions.update_id IS
  'Update the phone is running. NULL with build_reported_at set = the code that came with the store build.';

-- Replaces the whole report each time: a phone that went back to its store build
-- must lose the old update id. Returns whether a live phone login was found.
CREATE OR REPLACE FUNCTION public.note_session_build(
  p_version    TEXT,
  p_build      TEXT,
  p_os         TEXT DEFAULT NULL,
  p_update     UUID DEFAULT NULL,
  p_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_code_built TIMESTAMPTZ DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.account_sessions SET
    app_version       = coalesce(left(p_version, 32), app_version),
    build_number      = left(p_build, 16),
    os_version        = left(p_os, 32),
    update_id         = p_update,
    update_created_at = CASE WHEN p_update IS NULL THEN NULL ELSE p_updated_at END,
    code_built_at     = p_code_built,
    build_reported_at = now()
  WHERE session_id = nullif(auth.jwt() ->> 'session_id', '')::UUID
    AND user_id = auth.uid() AND surface = 'mobile' AND ended_at IS NULL;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.note_session_build(TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.note_session_build(TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
