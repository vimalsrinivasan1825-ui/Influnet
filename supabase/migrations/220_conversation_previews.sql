-- 220: the Messages list reads its last message from the conversation row.
--
-- /api/conversations asked Stream's servers for every chat's last message on
-- every load, after joining public.messages for the same thing. It was the
-- slowest screen in the app, about a second
-- (docs/operations/DATABASE_ARCHITECTURE_REVIEW_2026-12-26.md, fix 3).
--
-- last_message_at is what the list sorts and pages by. Until a first message it
-- is the time the conversation was made, so it is never null.

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS last_message_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_message_preview   TEXT,
  -- Not a foreign key: it only decides "You:" in a list, and a reference would
  -- add one more table to scan on every account deletion.
  ADD COLUMN IF NOT EXISTS last_message_sender_id UUID;

-- Backfill without the updated_at trigger, which would stamp every chat "now".
ALTER TABLE public.conversations DISABLE TRIGGER conversations_updated_at;
UPDATE public.conversations c
   SET last_message_at        = coalesce(m.created_at, c.created_at),
       last_message_preview   = nullif(left(m.body, 200), ''),
       last_message_sender_id = m.sender_user_id
  FROM public.conversations c2
  LEFT JOIN LATERAL (
    SELECT body, created_at, sender_user_id FROM public.messages
     WHERE conversation_id = c2.id AND NOT deleted
     ORDER BY created_at DESC LIMIT 1
  ) m ON TRUE
 WHERE c2.id = c.id;
ALTER TABLE public.conversations ENABLE TRIGGER conversations_updated_at;

-- Kept by the database, so both ways a message is stored (the Stream webhook
-- and POST /messages) stay in step without either having to remember.
CREATE OR REPLACE FUNCTION public.set_conversation_last_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- created_at can be sent by a client; a future one would hold a chat on top.
  v_at TIMESTAMPTZ := least(NEW.created_at, now());
BEGIN
  UPDATE public.conversations
     SET last_message_at        = v_at,
         last_message_preview   = nullif(left(NEW.body, 200), ''),
         last_message_sender_id = NEW.sender_user_id
   WHERE id = NEW.conversation_id
     AND (last_message_sender_id IS NULL OR last_message_at <= v_at);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.set_conversation_last_message() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS messages_set_last_message ON public.messages;
CREATE TRIGGER messages_set_last_message
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.set_conversation_last_message();

-- A deleted account's messages go with it, so its words must not stay behind in
-- the other person's list.
CREATE OR REPLACE FUNCTION public.clear_departed_preview()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.conversations
     SET last_message_preview = NULL, last_message_sender_id = NULL
   WHERE id = OLD.conversation_id AND last_message_sender_id = OLD.user_id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.clear_departed_preview() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS participants_clear_preview ON public.conversation_participants;
CREATE TRIGGER participants_clear_preview
  AFTER DELETE ON public.conversation_participants
  FOR EACH ROW EXECUTE FUNCTION public.clear_departed_preview();

-- A participant may update their conversation row (002), which would let one
-- side write the preview the other side reads. Only updated_at is theirs.
REVOKE UPDATE ON public.conversations FROM anon, authenticated;
GRANT UPDATE (updated_at) ON public.conversations TO authenticated;
