-- 268: which problems the Teams channel has been told about, so a problem gets
-- one card when it starts and one when it is over (lib/watchdog/problem-cards).
ALTER TABLE public.watchdog_state
  ADD COLUMN IF NOT EXISTS problems_told JSONB NOT NULL DEFAULT '{}'::jsonb;
