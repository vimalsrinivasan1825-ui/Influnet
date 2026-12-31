/**
 * The record every scheduled job leaves (migration 251): a row per run, so a job
 * that did not really run cannot look as if it did.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';

export type JobMode = 'off' | 'dry_run' | 'on';
export type RunStatus = 'ok' | 'partial' | 'failed' | 'blocked';
export type JobName = 'digest' | 'reminders' | 'services' | 'broadcasts' | 'engage';
/** 'timer' is the database; 'secret' is anything holding CRON_SECRET. */
export type Source = 'timer' | 'secret';

export interface Run {
  id: number | null;
  /** null for jobs that are switched somewhere else. */
  mode: JobMode | null;
  maxPeople: number;
}

export const PEOPLE_LIMIT = 25;
const IST_MS = 5.5 * 60 * 60 * 1000;

/**
 * A run to do. null = nothing to do (done today, or another copy has it).
 * undefined = it could not be recorded, so anything that messages people must
 * not send.
 */
export async function startRun(
  admin: SupabaseClient,
  job: JobName,
  source: Source,
  runId: number | null = null,
): Promise<Run | null | undefined> {
  try {
    const { data, error } = await (admin.rpc as any)('job_run_start', { p_job: job, p_run: runId, p_source: source });
    if (error) {
      logger.error('[jobs] run not started', { job, error: error.message });
      return undefined;
    }
    if (!data) return null;
    return { id: data.id ?? null, mode: data.mode ?? null, maxPeople: data.max_people ?? PEOPLE_LIMIT };
  } catch (err) {
    logger.error('[jobs] run not started', { job, error: String(err) });
    return undefined;
  }
}

/** Never throws: the work is done whether or not it can be written down. */
export async function finishRun(
  admin: SupabaseClient,
  run: Run | null | undefined,
  status: RunStatus,
  counts: Record<string, unknown> | null = null,
  error: string | null = null,
): Promise<void> {
  if (!run?.id) return;
  try {
    const res = await (admin.rpc as any)('job_run_finish', { p_run: run.id, p_status: status, p_counts: counts, p_error: error });
    if (res.error) logger.error('[jobs] run not finished', { run: run.id, error: res.error.message });
  } catch (err) {
    logger.error('[jobs] run not finished', { run: run.id, error: String(err) });
  }
}

/** The body the timer sends, or {} when there is none. */
export async function timerBody(req: Request): Promise<{ run?: unknown; runs?: Record<string, unknown> }> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

export const runId = (value: unknown): number | null => (typeof value === 'number' && value > 0 ? value : null);

/**
 * Records a job whose switch is somewhere else. It changes nothing about the
 * work: that happens whether or not it can be recorded.
 */
export async function recordRun<T>(
  admin: SupabaseClient,
  job: 'broadcasts' | 'engage',
  source: Source,
  requested: unknown,
  work: () => Promise<{ value: T; status: RunStatus; counts: Record<string, unknown> }>,
): Promise<T> {
  const run = await startRun(admin, job, source, source === 'timer' ? runId(requested) : null);
  try {
    const done = await work();
    await finishRun(admin, run, done.status, done.counts);
    return done.value;
  } catch (error) {
    await finishRun(admin, run, 'failed', null, 'The run stopped with an error. See the server logs.');
    throw error;
  }
}

/** A sign of life from a job that runs inside the server. */
export async function beat(admin: SupabaseClient, job: 'email_outbox', ok: boolean, detail: Record<string, unknown>): Promise<void> {
  try {
    await (admin.rpc as any)('job_beat', { p_job: job, p_ok: ok, p_detail: detail });
  } catch {
    // A missed beat shows up by itself.
  }
}

/** Nothing is sent from 21:00 to 09:00 IST. */
export function inQuietHours(now = new Date()): boolean {
  const hour = new Date(now.getTime() + IST_MS).getUTCHours();
  return hour < 9 || hour >= 21;
}

/**
 * Why a job must not send right now, or null. Over the limit it sends to nobody:
 * at this size that many people due at once means something is wrong.
 */
export function holdReason(due: number, maxPeople: number, now = new Date()): string | null {
  if (inQuietHours(now)) return 'Outside 09:00 to 21:00 IST. Nothing was sent.';
  if (due > maxPeople) return `${due} people are due, over the limit of ${maxPeople}. Nothing was sent.`;
  return null;
}

/** A server that only records messages (BROADCAST_DRY_RUN) stays that way here too. */
export function sendMode(mode: JobMode | null): JobMode | null {
  return mode === 'on' && (process.env.BROADCAST_DRY_RUN || '').trim() === 'true' ? 'dry_run' : mode;
}
