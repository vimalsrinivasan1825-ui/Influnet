-- 304: the admin users list, one page at a time.
--
-- The console used to read every profile and every login to draw this list. On
-- 2 January 2027 the live database ran out of memory and froze; reads that grow
-- with every signup are the first thing to stop doing. One call now answers one
-- page, and counts the rest here instead of sending them.
--
-- Called with the service key after withAdmin (lib/api.ts). The caller's hidden
-- field groups come in as p_hidden: a search must not find a person by an email
-- the searcher may not see, or guessing letters would spell it out.
--
-- The rules mirror lib/admin-user-filter.ts. Days are India days.
CREATE OR REPLACE FUNCTION public.admin_users_page(
  p_kind   TEXT DEFAULT 'real',
  p_role   TEXT DEFAULT 'all',
  p_status TEXT DEFAULT 'all',
  p_joined TEXT DEFAULT 'all',
  p_seen   TEXT DEFAULT 'all',
  p_state  TEXT DEFAULT 'all',
  p_search TEXT DEFAULT '',
  p_hidden TEXT[] DEFAULT '{}',
  p_hide_user UUID DEFAULT NULL,
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH q AS (
    SELECT lower(regexp_replace(btrim(coalesce(p_search, '')), '^@', '')) AS term,
           (now() AT TIME ZONE 'Asia/Kolkata')::DATE AS today
  ),
  people AS MATERIALIZED (
    SELECT p.id, p.role::TEXT AS role, p.email, p.name, p.phone, p.location, p.created_at, p.updated_at,
           p.is_test_user, p.last_active_at, p.verification_status,
           u.last_sign_in_at, greatest(p.last_active_at, u.last_sign_in_at) AS last_seen_at,
           b.company_name, b.industry, b.approval_status::TEXT AS approval_status, i.username, i.niche,
           nullif(btrim(regexp_replace(p.location, '^.*,', '')), '') AS state,
           CASE CASE WHEN p.role::TEXT = 'business_owner' THEN b.approval_status::TEXT ELSE p.verification_status END
             WHEN 'verified' THEN 'verified' WHEN 'approved' THEN 'verified'
             WHEN 'rejected' THEN 'rejected'
             WHEN 'pending' THEN 'waiting' WHEN 'in_review' THEN 'waiting'
             WHEN 'needs_more_info' THEN 'waiting' WHEN 'pending_review' THEN 'waiting'
             ELSE 'none' END AS status
    FROM profiles p
    LEFT JOIN auth.users u ON u.id = p.id
    LEFT JOIN business_profiles b ON b.user_id = p.id AND p.role::TEXT = 'business_owner'
    LEFT JOIN influencer_profiles i ON i.user_id = p.id AND p.role::TEXT = 'influencer'
    WHERE p.id IS DISTINCT FROM p_hide_user
  ),
  of_kind AS (SELECT * FROM people WHERE is_test_user = (p_kind = 'test')),
  -- Everything but the role, so each role tab can say how many it holds.
  found AS MATERIALIZED (
    SELECT k.* FROM of_kind k CROSS JOIN q
    WHERE (p_status = 'all' OR (k.role <> 'admin' AND k.status = p_status))
      AND (p_state = 'all' OR 'location' = ANY (p_hidden) OR k.state = p_state)
      AND CASE p_joined
            WHEN 'today' THEN (k.created_at AT TIME ZONE 'Asia/Kolkata')::DATE > q.today - 1
            WHEN '7'     THEN (k.created_at AT TIME ZONE 'Asia/Kolkata')::DATE > q.today - 7
            WHEN '30'    THEN (k.created_at AT TIME ZONE 'Asia/Kolkata')::DATE > q.today - 30
            ELSE TRUE END
      AND CASE p_seen
            WHEN 'never'  THEN k.last_seen_at IS NULL
            WHEN 'today'  THEN (k.last_seen_at AT TIME ZONE 'Asia/Kolkata')::DATE > q.today - 1
            WHEN '7'      THEN (k.last_seen_at AT TIME ZONE 'Asia/Kolkata')::DATE > q.today - 7
            WHEN 'away7'  THEN (k.last_seen_at AT TIME ZONE 'Asia/Kolkata')::DATE <= q.today - 7
            WHEN 'away30' THEN (k.last_seen_at AT TIME ZONE 'Asia/Kolkata')::DATE <= q.today - 30
            ELSE TRUE END
      AND (q.term = ''
           OR strpos(lower(k.name), q.term) > 0
           OR strpos(lower(k.username), q.term) > 0
           OR strpos(lower(k.company_name), q.term) > 0
           OR (NOT 'email' = ANY (p_hidden) AND strpos(lower(k.email), q.term) > 0)
           OR (NOT 'phone' = ANY (p_hidden) AND strpos(lower(k.phone), q.term) > 0))
  ),
  page AS (
    SELECT * FROM found WHERE p_role = 'all' OR role = p_role
    ORDER BY created_at DESC, id
    LIMIT least(greatest(p_limit, 1), 200) OFFSET greatest(p_offset, 0)
  ),
  -- A login with no profile: a signup that never finished. Not our test robots.
  stalled AS MATERIALIZED (
    SELECT u.id, u.email, u.created_at, u.last_sign_in_at, u.email_confirmed_at, u.raw_user_meta_data AS meta
    FROM auth.users u
    WHERE u.email <> '' AND u.id IS DISTINCT FROM p_hide_user
      AND u.email !~* '@(test\.influnet\.com|influnet-audit\.test)$'
      AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = u.id)
  )
  SELECT jsonb_build_object(
    'users', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'role', role, 'email', email, 'name', name, 'phone', phone, 'location', location,
        'created_at', created_at, 'updated_at', updated_at, 'is_test_user', is_test_user,
        'verification_status', verification_status, 'last_active_at', last_active_at,
        'last_sign_in_at', last_sign_in_at, 'last_seen_at', last_seen_at,
        'company_name', company_name, 'business_industry', industry, 'approval_status', approval_status,
        'username', username, 'niche', niche) ORDER BY created_at DESC, id) FROM page), '[]'::jsonb),
    'total', (SELECT count(*) FROM found WHERE p_role = 'all' OR role = p_role),
    'roles', (SELECT jsonb_build_object(
        'all', count(*),
        'influencer', count(*) FILTER (WHERE role = 'influencer'),
        'business_owner', count(*) FILTER (WHERE role = 'business_owner'),
        'admin', count(*) FILTER (WHERE role = 'admin')) FROM found),
    -- The whole Real or Test side, whatever the filters say.
    'summary', (SELECT jsonb_build_object(
        'all', count(*),
        'creators', count(*) FILTER (WHERE role = 'influencer'),
        'businesses', count(*) FILTER (WHERE role = 'business_owner'),
        'team', count(*) FILTER (WHERE role = 'admin'),
        'creators_verified', count(*) FILTER (WHERE role = 'influencer' AND verification_status = 'verified'),
        'businesses_approved', count(*) FILTER (WHERE role = 'business_owner' AND approval_status = 'approved'),
        'back_in_7_days', count(*) FILTER (WHERE last_seen_at > now() - INTERVAL '7 days')) FROM of_kind),
    'states', CASE WHEN 'location' = ANY (p_hidden) THEN '[]'::jsonb
                   ELSE coalesce((SELECT jsonb_agg(DISTINCT state) FROM of_kind WHERE state IS NOT NULL), '[]'::jsonb) END,
    'counts', jsonb_build_object(
        'real', (SELECT count(*) FROM people WHERE NOT is_test_user AND role <> 'admin'),
        'test', (SELECT count(*) FROM people WHERE is_test_user),
        'orphaned', (SELECT count(*) FROM stalled)),
    -- The newest hundred; 'orphaned' above counts them all.
    'orphans', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', s.id, 'email', s.email, 'created_at', s.created_at, 'last_sign_in_at', s.last_sign_in_at,
        'role', coalesce(s.meta ->> 'role', 'unknown'), 'name', coalesce(s.meta ->> 'name', ''),
        'username', s.meta ->> 'username', 'phone', NULL, 'location', NULL,
        'orphaned', TRUE, 'email_confirmed', s.email_confirmed_at IS NOT NULL) ORDER BY s.created_at DESC)
      FROM (SELECT * FROM stalled ORDER BY created_at DESC LIMIT 100) s), '[]'::jsonb)
  );
$$;

-- Real emails and phones come out of this: the server only.
REVOKE ALL ON FUNCTION public.admin_users_page(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], UUID, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_users_page(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], UUID, INT, INT) TO service_role;
