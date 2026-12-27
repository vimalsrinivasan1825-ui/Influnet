-- 227: one name for the file column on project_stage_entries.
--
-- 064 created it as file_url, and that is what staging has. The dev table was
-- older and calls it file_path, which is what the API has always used. So
-- posting an update worked on dev and failed for every real user with "Could
-- not post the update", and the updates list came back empty.
--
-- Renames file_url where it exists. Where file_path is already there this does
-- nothing. Safe to run twice.
DO $$
DECLARE
  has_url  BOOLEAN;
  has_path BOOLEAN;
BEGIN
  SELECT coalesce(bool_or(column_name = 'file_url'), FALSE),
         coalesce(bool_or(column_name = 'file_path'), FALSE)
    INTO has_url, has_path
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'project_stage_entries';

  IF has_url AND NOT has_path THEN
    ALTER TABLE public.project_stage_entries RENAME COLUMN file_url TO file_path;
  END IF;
END $$;

ALTER TABLE public.project_stage_entries ADD COLUMN IF NOT EXISTS file_path TEXT;
ALTER TABLE public.project_stage_entries ADD COLUMN IF NOT EXISTS file_public_id TEXT;

NOTIFY pgrst, 'reload schema';
