-- 290: the words and pictures of the first collab, changed from the console.
--
-- The app has every text built in (packages/core/src/first-collab-text.ts). A row
-- here holds only what differs, and the newest row is what creators see. Rows are
-- never changed or deleted: going back means publishing an older one again.
--
-- `follows` is the version the editor had open. It is unique, so when two people
-- publish at the same time the second one is told instead of undoing the first.
-- Server-only, like 224: no policy, no grant to anon or authenticated.

CREATE TABLE IF NOT EXISTS public.first_collab_copy (
  version    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  follows    BIGINT NOT NULL UNIQUE,
  text       JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(text) = 'object'),
  art        JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(art) = 'object'),
  note       TEXT CHECK (note IS NULL OR char_length(note) <= 200),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (pg_column_size(text) + pg_column_size(art) < 65536)
);

ALTER TABLE public.first_collab_copy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.first_collab_copy FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.first_collab_copy TO service_role;

-- Pictures for the app's own screens. Uploaded by the server only, read by everyone.
-- PNG and WebP too: these pictures stand on the page without a background.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('app-images', 'app-images', TRUE, 1048576, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- "Have the team contact me" is gone from the app: creators write to Support.
UPDATE public.first_collab_settings SET help_open = FALSE;
