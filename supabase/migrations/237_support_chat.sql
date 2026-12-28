-- 237: "Influnet Support" in Messages. One conversation per person, made of the
-- support_tickets and ticket_messages that already exist (migration 098).
--
-- The only thing missing was what the person has already read, so the chat row
-- can say how many replies are new. Existing tickets start as read: nobody
-- should open the app to a badge for an answer they saw months ago.
ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS user_read_at timestamptz NOT NULL DEFAULT now();

COMMENT ON COLUMN public.support_tickets.user_read_at IS
  'The newest reply from the team this person has seen. Later ones count as unread in the support chat.';
