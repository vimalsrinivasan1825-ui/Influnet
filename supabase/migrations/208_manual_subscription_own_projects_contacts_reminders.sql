-- 208: Manual subscriptions, creator's own projects, contacts, shoot reminders.
--
-- 1. MANUAL SUBSCRIPTION. An admin can grant Pro for a fixed window
--    (starts_at → current_period_end) without Razorpay. It reuses the same
--    `subscriptions` row, so current_tier() — the one gate everything asks —
--    keeps working; the only change is that a future starts_at is not yet
--    active. `manual` marks rows no webhook should be trusted to describe.
--
-- 2. PERSONAL PROJECTS ("Other customer"). campaign_projects needs a second
--    account (counterparty NOT NULL, mutual sign-off, payment gates), so a
--    creator's off-platform job cannot be one. It is a separate, owner-only
--    table with a simple status, and the stage machine is left untouched.
--    Projects that come through Influnet are always "Influnet customer".
--
-- 3. CLIENT CONTACTS, split `client` / `other`. Owner-only.
--
-- 4. SHOOT REMINDERS. Owner-only rows; the phone schedules a local alarm
--    notification from them, so they still ring offline.
--
-- All three new tables: RLS = the owner and nobody else.

-- ── 1. Manual subscription ─────────────────────────────────────────────────
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS manual     BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS starts_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS granted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS grant_note TEXT;

CREATE OR REPLACE FUNCTION public.current_tier(p_user UUID DEFAULT auth.uid())
RETURNS public.plan_tier
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT CASE
        WHEN s.status IN ('active', 'authenticated')
             AND COALESCE(s.starts_at, '-infinity'::TIMESTAMPTZ) <= now()
             AND GREATEST(
                   COALESCE(s.current_period_end, '-infinity'::TIMESTAMPTZ),
                   COALESCE(s.grace_until,        '-infinity'::TIMESTAMPTZ)
                 ) > now()
        THEN s.tier
      END
      FROM public.subscriptions s
      WHERE s.user_id = p_user
    ),
    'free'::public.plan_tier
  );
$$;
REVOKE EXECUTE ON FUNCTION public.current_tier(UUID) FROM PUBLIC, authenticated, anon;

-- ── 2. Client contacts ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.client_contacts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL DEFAULT 'client' CHECK (kind IN ('client', 'other')),
  name          TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  company       TEXT CHECK (company IS NULL OR char_length(company) <= 120),
  phone         TEXT CHECK (phone IS NULL OR char_length(phone) <= 40),
  email         TEXT CHECK (email IS NULL OR char_length(email) <= 200),
  notes         TEXT CHECK (notes IS NULL OR char_length(notes) <= 2000),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_contacts_owner_idx
  ON public.client_contacts (owner_user_id, kind, name);

-- ── 3. Personal projects (customer source = Other customer) ────────────────
CREATE TABLE IF NOT EXISTS public.personal_projects (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title         TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  description   TEXT CHECK (description IS NULL OR char_length(description) <= 4000),
  contact_id    UUID REFERENCES public.client_contacts(id) ON DELETE SET NULL,
  customer_name TEXT CHECK (customer_name IS NULL OR char_length(customer_name) <= 160),
  budget        NUMERIC CHECK (budget IS NULL OR budget >= 0),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  start_date    DATE,
  due_date      DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS personal_projects_owner_idx
  ON public.personal_projects (owner_user_id, updated_at DESC);

-- ── 4. Shoot reminders ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.shoot_reminders (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title               TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  note                TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  location            TEXT CHECK (location IS NULL OR char_length(location) <= 200),
  remind_at           TIMESTAMPTZ NOT NULL,
  -- remind_at is the moment the alarm rings. A project is optional and is one of the two kinds, never both.
  project_id          BIGINT REFERENCES public.campaign_projects(id) ON DELETE SET NULL,
  personal_project_id UUID REFERENCES public.personal_projects(id) ON DELETE SET NULL,
  done                BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT shoot_reminders_one_project CHECK (project_id IS NULL OR personal_project_id IS NULL)
);
CREATE INDEX IF NOT EXISTS shoot_reminders_owner_idx
  ON public.shoot_reminders (owner_user_id, done, remind_at);

-- ── RLS: owner only, every verb ────────────────────────────────────────────
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['client_contacts', 'personal_projects', 'shoot_reminders'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_owner', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated '
      'USING (auth.uid() = owner_user_id) WITH CHECK (auth.uid() = owner_user_id)',
      t || '_owner', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE TRUNCATE ON public.%I FROM authenticated', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_updated_at', t);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      t || '_updated_at', t);
  END LOOP;
END $$;
