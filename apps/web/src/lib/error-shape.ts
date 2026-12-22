/**
 * Turn anything that was thrown or returned as an error into a real `Error`
 * with a readable message, for the Sentry reporters (server and browser).
 *
 * Most failures here are not `Error` instances. Supabase and PostgREST return
 * plain objects like `{ message, code, details, hint }`, and `String()` on one
 * of those is "[object Object]" — which is exactly what Sentry showed for the
 * 2026-12-21 social-accounts failure, hiding the actual database error.
 *
 * No imports on purpose: the browser reporter uses this too, and must not pull
 * the server env schema into the bundle.
 */

const MAX_MESSAGE = 500;

export interface DescribedError {
  error: Error;
  /** The original object's own fields (code, details, hint…), when it had any. */
  fields?: Record<string, unknown>;
}

function clip(s: string): string {
  return s.length > MAX_MESSAGE ? `${s.slice(0, MAX_MESSAGE)}…` : s;
}

export function describeError(value: unknown): DescribedError {
  if (value instanceof Error) return { error: value };

  if (value == null || typeof value !== 'object') {
    return { error: new Error(clip(String(value ?? 'Unknown error'))) };
  }

  const obj = value as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v == null || typeof v === 'function') continue;
    fields[k] = typeof v === 'object' ? safeJson(v) : v;
  }

  const message = typeof obj.message === 'string' && obj.message.trim() ? obj.message.trim() : null;
  const code = typeof obj.code === 'string' || typeof obj.code === 'number' ? String(obj.code) : null;
  const text = message
    ? code ? `${code}: ${message}` : message
    : safeJson(obj);

  const error = new Error(clip(text));
  if (typeof obj.name === 'string' && obj.name) error.name = obj.name;
  // A plain object has no stack of its own; keep it if it carried one.
  if (typeof obj.stack === 'string') error.stack = obj.stack;
  return { error, fields: Object.keys(fields).length ? fields : undefined };
}

function safeJson(v: unknown): string {
  try {
    return clip(JSON.stringify(v) ?? String(v));
  } catch {
    return '[unserialisable object]';
  }
}

/**
 * `next dev` on someone's own machine. Errors there are the developer's, not a
 * user's, and must not land in the team's alert inbox. `NODE_ENV` is set by
 * Next itself (and inlined into the browser bundle), so a deployed container
 * running `next start` is never "development". Set `SENTRY_REPORT_LOCAL=true`
 * (server) or `NEXT_PUBLIC_SENTRY_REPORT_LOCAL=true` (browser) to test Sentry
 * locally on purpose.
 */
export function isLocalDevelopment(override: string | undefined): boolean {
  return process.env.NODE_ENV === 'development' && override !== 'true';
}
