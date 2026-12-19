-- Migration 204: an "on hold" answer for collaboration requests.
--
-- A creator who is interested but not ready to decide can now park a request
-- instead of leaving it unanswered or declining it. The value is added here on
-- its own because Postgres cannot use a new enum value inside the transaction
-- that adds it; everything that uses 'on_hold' is in migration 205.
ALTER TYPE public.collab_status ADD VALUE IF NOT EXISTS 'on_hold';
