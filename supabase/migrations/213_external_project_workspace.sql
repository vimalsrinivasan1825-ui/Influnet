-- 213: External projects become a workspace.
--
-- 208 gave creators a plain record for work outside Influnet ("Other
-- customer": title, customer, budget, dates, status). This makes each one a
-- project they can run from start to finish:
--   * status gains `planning` and `on_hold`; a project lists its platforms;
--   * personal_project_entries holds what happens inside it, one row per
--       task         a checklist item, optionally due
--       deliverable  a post / reel / video with its own status and post link
--       payment      money received from the customer (amount, date, method)
--       note         a running log entry
--
-- Owner-only, like 208. The insert check also requires the parent project to
-- be the caller's, so nobody can hang rows off someone else's project id.

-- ── personal_projects ──────────────────────────────────────────────────────
DO $$
DECLARE c TEXT;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.personal_projects'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.personal_projects DROP CONSTRAINT %I', c);
  END LOOP;
END $$;

ALTER TABLE public.personal_projects
  ADD CONSTRAINT personal_projects_status_check
  CHECK (status IN ('planning', 'active', 'on_hold', 'completed', 'cancelled'));

ALTER TABLE public.personal_projects
  ADD COLUMN IF NOT EXISTS platforms TEXT[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_projects_platforms_check') THEN
    ALTER TABLE public.personal_projects
      ADD CONSTRAINT personal_projects_platforms_check CHECK (cardinality(platforms) <= 12);
  END IF;
END $$;

-- ── personal_project_entries ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.personal_project_entries (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    UUID NOT NULL REFERENCES public.personal_projects(id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('task', 'deliverable', 'payment', 'note')),
  title         TEXT CHECK (title IS NULL OR char_length(btrim(title)) BETWEEN 1 AND 200),
  body          TEXT CHECK (body IS NULL OR char_length(body) <= 4000),
  done          BOOLEAN NOT NULL DEFAULT FALSE,
  status        TEXT CHECK (status IS NULL OR status IN ('todo', 'in_progress', 'submitted', 'approved', 'posted')),
  due_date      DATE,
  link          TEXT CHECK (link IS NULL OR char_length(link) <= 500),
  amount        NUMERIC CHECK (amount IS NULL OR amount > 0),
  happened_on   DATE,
  method        TEXT CHECK (method IS NULL OR char_length(method) <= 40),
  sort          INT NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT personal_project_entries_shape CHECK (
    (kind IN ('task', 'deliverable') AND title IS NOT NULL)
    OR (kind = 'payment' AND amount IS NOT NULL)
    OR (kind = 'note' AND body IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS personal_project_entries_project_idx
  ON public.personal_project_entries (project_id, kind, sort, created_at);
CREATE INDEX IF NOT EXISTS personal_project_entries_owner_idx
  ON public.personal_project_entries (owner_user_id);

ALTER TABLE public.personal_project_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.personal_project_entries FROM anon;
REVOKE TRUNCATE ON public.personal_project_entries FROM authenticated;

DROP POLICY IF EXISTS personal_project_entries_owner ON public.personal_project_entries;
CREATE POLICY personal_project_entries_owner ON public.personal_project_entries
  FOR ALL TO authenticated
  USING (auth.uid() = owner_user_id)
  WITH CHECK (
    auth.uid() = owner_user_id
    AND EXISTS (
      SELECT 1 FROM public.personal_projects p
      WHERE p.id = project_id AND p.owner_user_id = auth.uid()
    )
  );

DROP TRIGGER IF EXISTS personal_project_entries_updated_at ON public.personal_project_entries;
CREATE TRIGGER personal_project_entries_updated_at
  BEFORE UPDATE ON public.personal_project_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Touch the project when anything inside it changes, so "recently updated"
-- ordering reflects real activity.
CREATE OR REPLACE FUNCTION public.personal_project_entries_touch_project()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.personal_projects SET updated_at = now()
   WHERE id = COALESCE(NEW.project_id, OLD.project_id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS personal_project_entries_touch ON public.personal_project_entries;
CREATE TRIGGER personal_project_entries_touch
  AFTER INSERT OR UPDATE OR DELETE ON public.personal_project_entries
  FOR EACH ROW EXECUTE FUNCTION public.personal_project_entries_touch_project();
