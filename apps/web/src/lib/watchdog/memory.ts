import type { Memory } from './judge';

const WANTED = /^node_memory_(MemTotal|MemAvailable|SwapTotal|SwapFree)_bytes(?:\{[^}]*\})?\s+([0-9.eE+]+)\s*$/gm;

/** The four memory numbers out of Supabase's metrics page. Throws if one is missing. */
export function parseMemory(text: string): Memory {
  const bytes: Record<string, number> = {};
  for (const [, name, value] of text.matchAll(WANTED)) bytes[name] = Number(value);
  const mb = (name: string) => {
    if (!Number.isFinite(bytes[name])) throw new Error(`no ${name} in the metrics`);
    return Math.round(bytes[name] / 1_048_576);
  };
  return { total_mb: mb('MemTotal'), available_mb: mb('MemAvailable'), swap_used_mb: mb('SwapTotal') - mb('SwapFree') };
}

/**
 * How much memory the database machine has left. Running out of it froze the
 * live app on 2 January 2027, and SQL cannot see it.
 */
export async function readMemory(): Promise<Memory> {
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/customer/v1/privileged/metrics`, {
    headers: { Authorization: `Basic ${Buffer.from(`service_role:${process.env.SUPABASE_SERVICE_ROLE_KEY}`).toString('base64')}` },
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`metrics answered ${res.status}`);
  return parseMemory(await res.text());
}
