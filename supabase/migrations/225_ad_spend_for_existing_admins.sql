-- 225: "Spent on ads" for the admins who were there before it existed.
--
-- 176 gave every admin the sections of that day. 'ad_spend' came later (211),
-- so those admins were never offered it: the sidebar hid it and the page
-- refused them. This gives it to active admins who already manage payments and
-- can see money. Staff, disabled members, and anyone whose ad_spend level was
-- already set are left as they are.
UPDATE public.admin_members
   SET permissions = permissions || '{"ad_spend": "manage"}'::jsonb,
       updated_at = now()
 WHERE tier = 'admin'
   AND disabled_at IS NULL
   AND permissions ->> 'payments' = 'manage'
   AND NOT permissions ? 'ad_spend'
   AND NOT ('money' = ANY (coalesce(hidden_fields, '{}')));
