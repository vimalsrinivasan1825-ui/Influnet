-- 262: one paid check, then wait 24 hours.
--
-- Reading a social account is billed each time, and people pressed the button three or
-- four times in a row. The old limits lived in the server's memory and began again with
-- every release. This keeps each check here, so "24 hours since your last one" is true.
--
-- `kind` says what was checked: 'verify:<instagram name>', 'count:<network>' or
-- 'prove:<network>'. A check the network never answered is taken off again by the API.

CREATE TABLE IF NOT EXISTS public.paid_checks (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS paid_checks_user_idx ON public.paid_checks (user_id, kind, created_at DESC);
ALTER TABLE public.paid_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paid_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.paid_checks TO service_role;

-- {ok:true, id, left} or {ok:false, again_at}. Two taps at once take turns.
CREATE OR REPLACE FUNCTION public.take_paid_check(p_user UUID, p_kind TEXT, p_limit INT DEFAULT 1)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_used  INT;
  v_first TIMESTAMPTZ;
  v_id    BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('paid_check'), hashtext(p_user::TEXT || p_kind));
  DELETE FROM public.paid_checks WHERE user_id = p_user AND created_at < now() - INTERVAL '2 days';
  SELECT count(*), min(created_at) INTO v_used, v_first FROM (
    SELECT created_at FROM public.paid_checks
    WHERE user_id = p_user AND kind = p_kind AND created_at > now() - INTERVAL '24 hours'
    ORDER BY created_at DESC LIMIT greatest(p_limit, 1)) x;
  IF v_used >= greatest(p_limit, 1) THEN
    RETURN jsonb_build_object('ok', FALSE, 'again_at', v_first + INTERVAL '24 hours');
  END IF;
  INSERT INTO public.paid_checks (user_id, kind) VALUES (p_user, p_kind) RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'left', greatest(p_limit, 1) - v_used - 1);
END;
$$;
REVOKE ALL ON FUNCTION public.take_paid_check(UUID, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_paid_check(UUID, TEXT, INT) TO service_role;
