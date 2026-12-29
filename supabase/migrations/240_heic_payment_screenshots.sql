-- 240: take HEIC pictures as payment screenshots.
--
-- An iPhone can save screenshots as HEIC. The app sends the file with its real
-- type whatever the app calls it, so storage refused it and a brand could not
-- say it had paid (2026-12-29). Newer apps ask iOS for a JPEG; this lets the
-- apps already on people's phones through as well.
UPDATE storage.buckets
   SET allowed_mime_types = (
     SELECT array_agg(DISTINCT m) FROM unnest(allowed_mime_types || ARRAY['image/heic', 'image/heif']) AS m
   )
 WHERE id = 'project-assets'
   AND allowed_mime_types IS NOT NULL;
