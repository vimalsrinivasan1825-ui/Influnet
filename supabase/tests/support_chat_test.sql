\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); a uuid := gen_random_uuid();
  k uuid; why text; n int;
BEGIN
  INSERT INTO auth.users (id, email) VALUES (u, 'su@t.test'), (u2, 'su2@t.test'), (a, 'sa@t.test');
  INSERT INTO public.profiles (id, email, name, role) VALUES
    (u, 'su@t.test', 'Asha', 'influencer'), (u2, 'su2@t.test', 'Ravi', 'influencer'), (a, 'sa@t.test', 'Admin', 'admin')
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role;
  PERFORM set_config('request.test.uid', u::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.support_tickets (user_id, subject) VALUES (u, 'Hi') RETURNING id INTO k;
  INSERT INTO public.ticket_messages (ticket_id, author_id, body) VALUES (k, u, 'Hi');
  BEGIN INSERT INTO public.ticket_messages (ticket_id, author_id, body, from_admin) VALUES (k, u, 'fake', true); why := 'allowed';
  EXCEPTION WHEN insufficient_privilege THEN why := 'refused'; END;
  ASSERT why = 'refused', 'nobody can write as support';
  RESET ROLE;
  INSERT INTO public.ticket_messages (ticket_id, author_id, body, from_admin, created_at) VALUES (k, a, 'Hello', true, now() + interval '1 second');
  INSERT INTO public.ticket_messages (ticket_id, author_id, body, from_admin, internal) VALUES (k, a, 'secret', true, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.ticket_messages m JOIN public.support_tickets t ON t.id = m.ticket_id
   WHERE m.from_admin AND m.created_at > t.user_read_at;
  ASSERT n = 1, 'one unread reply, and the note is hidden: ' || n;
  UPDATE public.support_tickets SET user_read_at = now() + interval '1 second' WHERE id = k;
  ASSERT (SELECT user_read_at > now() FROM public.support_tickets WHERE id = k), 'can mark it read';
  RESET ROLE;
  PERFORM set_config('request.test.uid', u2::text, true);
  SET LOCAL ROLE authenticated;
  ASSERT NOT EXISTS (SELECT 1 FROM public.ticket_messages) AND NOT EXISTS (SELECT 1 FROM public.support_tickets), 'other people see nothing';
  RESET ROLE;
  RAISE NOTICE 'support_chat: all passed';
END $$;
ROLLBACK;
