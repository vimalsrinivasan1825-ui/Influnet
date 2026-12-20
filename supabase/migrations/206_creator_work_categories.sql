-- Migration 206: the areas a creator works in.
--
-- Separate from `niche` (what the audience follows them for: Fashion, Tech…).
-- This is the KIND of work they take on, so brands, film and TV productions can
-- tell a YouTuber from a short-film actor. The list is closed and mirrored in
-- packages/core WORK_CATEGORIES — a CHECK keeps a direct PostgREST call honest.

ALTER TABLE public.influencer_profiles
  ADD COLUMN IF NOT EXISTS work_categories TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.influencer_profiles
  DROP CONSTRAINT IF EXISTS influencer_work_categories_valid;
ALTER TABLE public.influencer_profiles
  ADD CONSTRAINT influencer_work_categories_valid CHECK (
    work_categories <@ ARRAY[
      'Brands', 'Movies', 'TV Serials', 'Short Films', 'Web Series',
      'Music & Albums', 'Advertisements', 'YouTube', 'Social Media', 'Events'
    ]::text[]
  );

COMMENT ON COLUMN public.influencer_profiles.work_categories IS
  'Areas of work the creator takes on (closed list, see WORK_CATEGORIES in packages/core).';

-- The column-level UPDATE allow-list (083) does not cover a new column.
GRANT UPDATE (work_categories) ON public.influencer_profiles TO authenticated;
