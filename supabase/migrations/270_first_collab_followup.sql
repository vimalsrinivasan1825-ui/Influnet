-- 270: following up creators by hand, in "First collab & nudges".
--
-- Many creators cannot be reached on their phone, and nobody could be given the
-- job of calling them.
--
--   SWITCH     first_collab_settings.help_open: "Have the team contact me" in the
--              app. Ships OFF; a super admin turns it on when someone can call.
--   WHO        first_collab_followups: which team member has this creator, whether
--              they are done, and the language to speak when the creator never
--              told us.
--   CONTACTS   a call is an admin_calls row (purpose first_collab), so it is in Call
--              tracking too. WhatsApp, email, Instagram and plain notes are
--              first_collab_contacts. first_collab_contact_log() reads both.
--
-- Only calls about the first collab are read here: someone holding this section
-- may not hold Call tracking.
-- Server-only, like 224: no policy, no grant to anon or authenticated.

ALTER TABLE public.first_collab_settings ADD COLUMN IF NOT EXISTS help_open BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.admin_calls DROP CONSTRAINT IF EXISTS admin_calls_purpose_check;
ALTER TABLE public.admin_calls ADD CONSTRAINT admin_calls_purpose_check
  CHECK (purpose IN ('onboarding', 'sales', 'renewal', 'payment', 'support', 'first_collab', 'other'));
CREATE INDEX IF NOT EXISTS admin_calls_user_idx ON public.admin_calls (user_id, called_at DESC) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.first_collab_followups (
  user_id     UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ,
  done_at     TIMESTAMPTZ,
  -- What they speak, when the team found out. Their own answer is in influencer_profiles.
  language    TEXT CHECK (language IS NULL OR char_length(btrim(language)) BETWEEN 1 AND 40)
);
CREATE INDEX IF NOT EXISTS first_collab_followups_owner_idx ON public.first_collab_followups (assigned_to) WHERE done_at IS NULL;

CREATE TABLE IF NOT EXISTS public.first_collab_contacts (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel    TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email', 'instagram', 'note')),
  result     TEXT CHECK (result IS NULL OR result IN ('sent', 'replied', 'not_interested')),
  note       TEXT CHECK (note IS NULL OR char_length(note) <= 2000),
  made_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((channel = 'note') = (result IS NULL)),
  CHECK (channel <> 'note' OR note IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS first_collab_contacts_user_idx ON public.first_collab_contacts (user_id, created_at DESC);

ALTER TABLE public.first_collab_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.first_collab_contacts  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.first_collab_followups, public.first_collab_contacts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.first_collab_followups, public.first_collab_contacts TO service_role;

-- Every try to reach one creator, whatever the channel.
CREATE OR REPLACE FUNCTION public.first_collab_contact_log(p_user UUID)
RETURNS TABLE (channel TEXT, result TEXT, note TEXT, at TIMESTAMPTZ, by_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT 'call', a.outcome, a.notes, a.called_at, p.name
    FROM public.admin_calls a LEFT JOIN public.profiles p ON p.id = a.called_by
   WHERE a.user_id = p_user AND a.purpose = 'first_collab'
  UNION ALL
  SELECT c.channel, c.result, c.note, c.created_at, p.name
    FROM public.first_collab_contacts c LEFT JOIN public.profiles p ON p.id = c.made_by
   WHERE c.user_id = p_user;
$$;

-- Who can be given a creator: whoever can act in this section.
CREATE OR REPLACE FUNCTION public.first_collab_team()
RETURNS TABLE (id UUID, name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, coalesce(nullif(btrim(p.name), ''), 'Team member')
    FROM public.profiles p LEFT JOIN public.admin_members m ON m.user_id = p.id
   WHERE p.role = 'admin'
     AND (p.is_super_admin OR (m.user_id IS NOT NULL AND m.disabled_at IS NULL
          AND public.admin_level_rank(m.permissions ->> 'first_collab') >= public.admin_level_rank('manage')));
$$;

-- Give creators to one team member, or to nobody. Returns how many changed.
CREATE OR REPLACE FUNCTION public.first_collab_assign(p_users UUID[], p_to UUID, p_by UUID)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n INT;
BEGIN
  IF p_to IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.first_collab_team() t WHERE t.id = p_to) THEN
    RAISE EXCEPTION 'not_on_team' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.first_collab_followups AS f (user_id, assigned_to, assigned_by, assigned_at)
  SELECT c.user_id, p_to, p_by, now() FROM public.first_collabs c WHERE c.user_id = ANY (p_users)
  ON CONFLICT (user_id) DO UPDATE SET assigned_to = excluded.assigned_to, assigned_by = excluded.assigned_by, assigned_at = excluded.assigned_at, done_at = NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- One try to reach a creator. Getting an answer closes their request to be
-- contacted, and finishes the job unless a call back is set.
CREATE OR REPLACE FUNCTION public.first_collab_contacted(
  p_user UUID, p_by UUID, p_channel TEXT, p_result TEXT, p_note TEXT DEFAULT NULL, p_call_back DATE DEFAULT NULL
)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_person   RECORD;
  v_answered BOOLEAN := p_result IN ('connected', 'converted', 'not_interested', 'replied');
BEGIN
  SELECT p.name, coalesce(h.phone, p.phone) AS phone INTO v_person
    FROM public.first_collabs c JOIN public.profiles p ON p.id = c.user_id
    LEFT JOIN public.first_collab_help h ON h.user_id = c.user_id AND h.status = 'open'
   WHERE c.user_id = p_user;
  IF NOT FOUND THEN RETURN FALSE; END IF;

  IF p_channel = 'call' THEN
    -- The call that was owed has now been made.
    UPDATE public.admin_calls SET follow_up_done = TRUE
     WHERE user_id = p_user AND purpose = 'first_collab' AND follow_up_on IS NOT NULL AND NOT follow_up_done;
    INSERT INTO public.admin_calls (user_id, contact_name, contact_phone, purpose, outcome, notes, follow_up_on, called_by, called_at)
    VALUES (p_user, left(coalesce(nullif(btrim(v_person.name), ''), 'Creator'), 120), left(v_person.phone, 40), 'first_collab', p_result, p_note, p_call_back, p_by, clock_timestamp());
  ELSE
    INSERT INTO public.first_collab_contacts (user_id, channel, result, note, made_by, created_at) VALUES (p_user, p_channel, p_result, p_note, p_by, clock_timestamp());
  END IF;

  IF v_answered THEN
    UPDATE public.first_collab_help SET status = 'done', handled_by = p_by, handled_at = now() WHERE user_id = p_user AND status = 'open';
    IF p_call_back IS NULL THEN
      UPDATE public.first_collab_followups SET done_at = now() WHERE user_id = p_user AND assigned_to IS NOT NULL AND done_at IS NULL;
      UPDATE public.admin_calls SET follow_up_done = TRUE
       WHERE user_id = p_user AND purpose = 'first_collab' AND follow_up_on IS NOT NULL AND NOT follow_up_done;
    END IF;
  END IF;
  RETURN TRUE;
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['first_collab_contact_log(UUID)', 'first_collab_team()', 'first_collab_assign(UUID[], UUID, UUID)',
                           'first_collab_contacted(UUID, UUID, TEXT, TEXT, TEXT, DATE)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- ── The list ───────────────────────────────────────────────────────────────
-- Dropped first: one more argument would otherwise leave two functions of the
-- same name, and neither PostgREST nor mcp_report() could tell them apart.
DROP FUNCTION IF EXISTS public.admin_first_collab_report(TEXT, TEXT, INT, INT);
DROP FUNCTION IF EXISTS public.admin_first_collab_report(TEXT, TEXT, INT, INT, TEXT);
CREATE FUNCTION public.admin_first_collab_report(
  p_search TEXT DEFAULT NULL,
  -- a status, an interest, a team member's id, or:
  -- needs | mine | unassigned | call_back | help | proof | unreachable
  p_filter   TEXT DEFAULT NULL,
  p_limit    INT DEFAULT 50,
  p_offset   INT DEFAULT 0,
  p_language TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_q TEXT := nullif(lower(btrim(coalesce(p_search, ''))), ''); v_today DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE; v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('first_collab', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  WITH people AS (
    SELECT c.*, p.name, p.email, ip.username, coalesce(p.is_test_user, FALSE) AS is_test, p.last_active_at,
           p.phone, ip.location, ip.instagram_handle,
           CASE WHEN jsonb_typeof(ip.languages) = 'array' THEN ip.languages ELSE '[]'::jsonb END AS languages,
           fu.language, fu.assigned_to, fu.assigned_at, fu.done_at, owner.name AS assigned_name,
           k.channel AS contact_channel, k.result AS contact_result, k.note AS contact_note, k.at AS contact_at, k.by_name AS contact_by,
           cb.call_back_on,
           d.reach,
           e.opens, e.questions, e.laters, e.last_reason, e.last_at,
           h.id AS help_id, h.way AS help_way, h.phone AS help_phone, h.best_time AS help_time, h.reason AS help_reason, h.note AS help_note, h.created_at AS help_at, h.ticket_id,
           CASE WHEN c.status <> 'offered' THEN 'started' WHEN h.id IS NOT NULL THEN 'help'
                WHEN e.laters >= 2 THEN 'pushed_back' WHEN e.questions > 0 OR e.opens >= 2 THEN 'interested'
                WHEN c.seen_at IS NOT NULL THEN 'looked' ELSE 'unopened' END AS interest
    FROM public.first_collabs c
    JOIN public.profiles p ON p.id = c.user_id
    LEFT JOIN public.influencer_profiles ip ON ip.user_id = c.user_id
    LEFT JOIN public.first_collab_help h ON h.user_id = c.user_id AND h.status = 'open'
    LEFT JOIN public.first_collab_followups fu ON fu.user_id = c.user_id
    LEFT JOIN public.profiles owner ON owner.id = fu.assigned_to
    LEFT JOIN LATERAL (SELECT * FROM public.first_collab_contact_log(c.user_id) l WHERE l.channel <> 'note' ORDER BY l.at DESC LIMIT 1) k ON TRUE
    LEFT JOIN LATERAL (SELECT min(a.follow_up_on) AS call_back_on FROM public.admin_calls a
        WHERE a.user_id = c.user_id AND a.purpose = 'first_collab' AND a.follow_up_on IS NOT NULL AND NOT a.follow_up_done) cb ON TRUE
    CROSS JOIN LATERAL public.push_reach(c.user_id) d
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE x.kind = 'open') AS opens, count(*) FILTER (WHERE x.kind = 'question') AS questions,
             count(*) FILTER (WHERE x.kind = 'later') AS laters, max(x.created_at) AS last_at,
             (array_agg(x.detail ORDER BY x.created_at DESC) FILTER (WHERE x.kind = 'later' AND x.detail IS NOT NULL))[1] AS last_reason
      FROM public.first_collab_events x WHERE x.user_id = c.user_id) e
  ), base AS (
    -- Someone has to write or call: they asked, a call back is due, or no
    -- notification reaches them and nobody has tried yet.
    SELECT x.*, (x.help_id IS NOT NULL OR coalesce(x.call_back_on <= v_today, FALSE)
                 OR (x.reach <> 'on' AND x.contact_at IS NULL AND x.status NOT IN ('won', 'missed'))) AS needs_us
    FROM people x
  ), filtered AS (
    SELECT * FROM base
    WHERE (p_filter IS NULL OR status = p_filter OR interest = p_filter
           OR (p_filter = 'unreachable' AND reach <> 'on')
           OR (p_filter = 'needs' AND needs_us)
           OR (p_filter = 'mine' AND assigned_to = auth.uid() AND done_at IS NULL)
           OR (p_filter = 'unassigned' AND needs_us AND (assigned_to IS NULL OR done_at IS NOT NULL))
           OR (p_filter = 'call_back' AND call_back_on <= v_today)
           OR (assigned_to::TEXT = p_filter AND done_at IS NULL)
           OR (p_filter = 'help' AND help_id IS NOT NULL) OR (p_filter = 'proof' AND proof_status = 'pending'))
      AND (p_language IS NULL OR language = p_language OR (language IS NULL AND languages ? p_language))
      AND (v_q IS NULL OR user_id::TEXT = v_q OR lower(coalesce(name, '')) LIKE '%' || v_q || '%' OR lower(coalesce(email, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(username, '')) LIKE '%' || v_q || '%')
  ), counted AS (SELECT * FROM base WHERE NOT is_test)
  SELECT jsonb_build_object(
    'settings', (SELECT to_jsonb(s) - 'id' - 'updated_by' FROM public.first_collab_settings s),
    'nudges', (SELECT jsonb_build_object('mode', n.mode, 'last_run_at', n.last_run_at, 'last_result', n.last_result, 'timer_ready', n.base_url IS NOT NULL) FROM public.nudge_settings n),
    'funnel', (SELECT jsonb_build_object('offered', count(*), 'opened', count(*) FILTER (WHERE seen_at IS NOT NULL),
        'accepted', count(*) FILTER (WHERE accepted_at IS NOT NULL), 'planned', count(*) FILTER (WHERE idea IS NOT NULL),
        'posted', count(*) FILTER (WHERE posted_at IS NOT NULL), 'won', count(*) FILTER (WHERE status = 'won')) FROM counted),
    'waiting', (SELECT jsonb_build_object('help', count(*) FILTER (WHERE help_id IS NOT NULL), 'proof', count(*) FILTER (WHERE proof_status = 'pending'),
        'reward', count(*) FILTER (WHERE reward_manual), 'needs', count(*) FILTER (WHERE needs_us),
        'unassigned', count(*) FILTER (WHERE needs_us AND (assigned_to IS NULL OR done_at IS NOT NULL)),
        'mine', count(*) FILTER (WHERE assigned_to = auth.uid() AND done_at IS NULL),
        'call_back', count(*) FILTER (WHERE call_back_on <= v_today),
        'unreachable', count(*) FILTER (WHERE reach <> 'on')) FROM base),
    'team', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name,
        'open', (SELECT count(*) FROM base b WHERE b.assigned_to = t.id AND b.done_at IS NULL),
        'done', (SELECT count(*) FROM base b WHERE b.assigned_to = t.id AND b.done_at IS NOT NULL)) ORDER BY t.name), '[]') FROM public.first_collab_team() t),
    'languages', (SELECT coalesce(jsonb_agg(l ORDER BY n DESC, l), '[]') FROM (SELECT l, count(*) AS n FROM base b
        CROSS JOIN LATERAL (SELECT b.language AS l WHERE b.language IS NOT NULL
          UNION ALL SELECT jsonb_array_elements_text(b.languages) WHERE b.language IS NULL) z GROUP BY l) y),
    'interest', (SELECT coalesce(jsonb_object_agg(interest, n), '{}') FROM (SELECT interest, count(*) AS n FROM counted GROUP BY 1) x),
    'questions', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT ev.detail AS key, count(*) AS n FROM public.first_collab_events ev JOIN counted b ON b.user_id = ev.user_id
        WHERE ev.kind = 'question' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8) x),
    'reasons', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT coalesce(ev.detail, 'none') AS key, count(*) AS n FROM public.first_collab_events ev JOIN counted b ON b.user_id = ev.user_id
        WHERE ev.kind = 'later' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8) x),
    'sends', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT reason, count(*) AS sent, count(opened_at) AS opened, count(coalesce(opened_at, returned_at)) AS returned
        FROM public.nudge_log WHERE sent_at > now() - INTERVAL '30 days' GROUP BY 1 ORDER BY 2 DESC, 1) x),
    'total', (SELECT count(*) FROM filtered),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(f) - 'reel_code' - 'handle_key' ORDER BY (f.proof_status = 'pending') DESC NULLS LAST, (f.help_id IS NOT NULL) DESC, f.needs_us DESC, f.offered_at DESC, f.id)
      FROM (SELECT * FROM filtered ORDER BY (proof_status = 'pending') DESC NULLS LAST, (help_id IS NOT NULL) DESC, needs_us DESC, offered_at DESC, id
            LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0)) f), '[]')
  ) INTO v_result;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_first_collab_report(TEXT, TEXT, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_first_collab_report(TEXT, TEXT, INT, INT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_first_collab_history(p_user UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.admin_has_permission('first_collab', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('rows', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.at DESC) FROM (
    SELECT * FROM (
      SELECT kind, detail, created_at AS at, NULL::TIMESTAMPTZ AS opened_at, NULL::TIMESTAMPTZ AS returned_at, NULL::TEXT AS push,
             NULL::TEXT AS note, NULL::TEXT AS by_name FROM public.first_collab_events WHERE user_id = p_user
      UNION ALL SELECT 'sent', title, sent_at, opened_at, returned_at, push, NULL, NULL FROM public.nudge_log WHERE user_id = p_user
      UNION ALL SELECT 'team_' || l.channel, l.result, l.at, NULL, NULL, NULL, l.note, l.by_name FROM public.first_collab_contact_log(p_user) l) u
    ORDER BY at DESC LIMIT 200) x), '[]'));
END;
$$;
