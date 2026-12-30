-- 244: a broadcast has three pictures, each with its own switch.
--
--   icon_url          square, the small picture at the right of a notification
--   image_url         wide (2:1), seen when the notification is pulled open
--   in_app_image_url  tall (4:5), the poster on the card inside the app
--
-- A switch hides a picture without losing it. Until now one picture did all
-- three jobs, so a tall poster filled the notification and a wide one was small
-- in the app.

ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS icon_url          TEXT CHECK (icon_url IS NULL OR icon_url ~ '^https://'),
  ADD COLUMN IF NOT EXISTS in_app_image_url  TEXT CHECK (in_app_image_url IS NULL OR in_app_image_url ~ '^https://'),
  ADD COLUMN IF NOT EXISTS show_icon         BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS show_banner       BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS show_in_app_image BOOLEAN NOT NULL DEFAULT TRUE;

-- What was sent before keeps showing its picture inside the app.
UPDATE public.broadcasts SET in_app_image_url = image_url
 WHERE image_url IS NOT NULL AND in_app_image_url IS NULL
   AND created_at < TIMESTAMPTZ '2026-12-30 00:00+05:30';

CREATE OR REPLACE FUNCTION public.claim_broadcast_deliveries(p_channel TEXT, p_limit INT DEFAULT 500)
RETURNS TABLE (
  id BIGINT, run_id UUID, broadcast_id UUID, user_id UUID, device_id UUID, expo_token TEXT,
  kind TEXT, title TEXT, body TEXT, image_url TEXT, deep_link TEXT, cta_label TEXT, guide_id TEXT,
  in_app_style TEXT, attempts INT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH picked AS (
    SELECT d.id
    FROM public.broadcast_deliveries d
    JOIN public.broadcasts b ON b.id = d.broadcast_id
    WHERE d.channel = p_channel
      AND b.status NOT IN ('paused', 'cancelled')
      AND (
        d.status = 'queued'
        OR (d.status = 'deferred' AND d.not_before <= now())
        OR (d.status = 'sending' AND d.claimed_at < now() - INTERVAL '10 minutes' AND d.attempts < 5)
      )
    ORDER BY d.id
    LIMIT least(greatest(coalesce(p_limit, 500), 1), 2000)
    FOR UPDATE OF d SKIP LOCKED
  ),
  upd AS (
    UPDATE public.broadcast_deliveries d
       SET status = 'sending', attempts = d.attempts + 1, claimed_at = now()
      FROM picked
     WHERE d.id = picked.id
    RETURNING d.*
  )
  SELECT u.id, u.run_id, u.broadcast_id, u.user_id, u.device_id, u.expo_token,
         b.kind, b.title, b.body,
         -- A phone takes one picture per notification: the wide one if it is on,
         -- else the small square one.
         CASE WHEN p_channel = 'push' THEN COALESCE(
           CASE WHEN b.show_banner THEN b.image_url END,
           CASE WHEN b.show_icon THEN b.icon_url END) END,
         b.deep_link, b.cta_label, b.guide_id, b.in_app_style, u.attempts
  FROM upd u JOIN public.broadcasts b ON b.id = u.broadcast_id
  ORDER BY u.id;
$$;

CREATE OR REPLACE FUNCTION public.get_my_announcements()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'sent_at' DESC), '[]'::jsonb)
  FROM (
    SELECT DISTINCT ON (b.id) jsonb_build_object(
             'broadcast_id', b.id, 'delivery_id', d.id, 'kind', b.kind, 'style', b.in_app_style,
             'title', b.title, 'body', b.body, 'image_url', CASE WHEN b.show_in_app_image THEN b.in_app_image_url END, 'deep_link', b.deep_link,
             'cta_label', b.cta_label, 'guide_id', b.guide_id, 'sent_at', d.sent_at) AS x
    FROM public.broadcast_deliveries d
    JOIN public.broadcasts b ON b.id = d.broadcast_id
    LEFT JOIN public.announcement_views v ON v.user_id = d.user_id AND v.broadcast_id = b.id
    WHERE d.user_id = auth.uid()
      AND d.channel = 'in_app'
      AND d.status IN ('sent', 'delivered')
      AND b.in_app_style IN ('banner', 'modal')
      AND b.status NOT IN ('cancelled')
      AND d.sent_at > now() - INTERVAL '14 days'
      AND v.dismissed_at IS NULL
    ORDER BY b.id, d.sent_at DESC
    LIMIT 5
  ) s;
$$;
