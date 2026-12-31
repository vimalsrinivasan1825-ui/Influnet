/**
 * "Check now" for the control room and Claude: every outside service is really
 * called, with the readers the morning summary uses, plus the websites, the
 * servers and the latest builds. Every call is free and reads only.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { serviceContext } from './index';
import { azureSignIn, azureToken, bearer, get, json, num, readServices, timed, type Context, type Row } from './readers';

export interface LiveChecks {
  checked_at: string;
  services: Row[];
  sites: Row[];
  servers: Row[];
  builds: Row[];
}

const SITES = [
  ['influnet.io', 'Website (influnet.io)'],
  ['staging.influnet.io', 'Live app (staging.influnet.io)'],
] as const;

async function site(ctx: Context, host: string, name: string): Promise<Row> {
  const row = { key: host, name };
  try {
    const { status, body } = await get(ctx, `https://${host}/api/health`);
    if (status === 200 && body?.status === 'healthy') return { ...row, state: 'working', note: 'Answers, and its database answers.' };
    return { ...row, state: 'problem', note: `It answered with an error (${status}).` };
  } catch {
    return { ...row, state: 'problem', note: 'It did not answer in 15 seconds.' };
  }
}

/** Processor, memory, restarts and copies over the last hour, from Azure's own figures. */
export async function server(ctx: Context, id: string, token: () => Promise<string>): Promise<Row> {
  const name = id.split('/').pop()!;
  const query = new URLSearchParams({
    'api-version': '2023-10-01', metricnames: 'CpuPercentage,MemoryPercentage,RestartCount,Replicas',
    timespan: 'PT1H', interval: 'PT5M', aggregation: 'Average,Maximum',
  });
  const body = await json(ctx, `https://management.azure.com${id}/providers/Microsoft.Insights/metrics?${query}`, bearer(await token()));
  const points = (metric: string): { average?: number; maximum?: number; timeStamp?: string }[] =>
    (body.value ?? []).find((v: any) => v.name?.value === metric)?.timeseries?.[0]?.data?.filter((d: any) => typeof d.maximum === 'number') ?? [];
  const [cpu, memory, restarts, copies] = ['CpuPercentage', 'MemoryPercentage', 'RestartCount', 'Replicas'].map(points);
  const row = { key: name, name: `Server ${name}` };
  if (!copies.length || copies.at(-1)!.maximum === 0) return { ...row, state: 'off', note: 'Asleep: nobody is using it. It wakes up on the next visit.' };
  if (!cpu.length || !memory.length) return { ...row, state: 'could_not_check' };
  const most = (p: { maximum?: number }[]) => Math.max(...p.map((d) => num(d.maximum)));
  // The count only ever grows while a copy lives, so a restart is a rise.
  const restarted = restarts.findLast((d, i) => i > 0 && d.maximum! > restarts[i - 1].maximum!);
  const at = restarted?.timeStamp ? ` at about ${new Date(restarted.timeStamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' })}` : '';
  return {
    ...row,
    state: restarted || most(memory) >= 90 ? 'problem' : 'working',
    note: `Processor ${Math.round(num(cpu.at(-1)!.average))}% now, ${Math.round(most(cpu))}% at most in the last hour. Memory ${Math.round(num(memory.at(-1)!.average))}% now, ${Math.round(most(memory))}% at most. ${copies.at(-1)!.maximum} ${copies.at(-1)!.maximum === 1 ? 'copy' : 'copies'} running.${restarted ? ` It restarted${at}.` : ''}`,
  };
}

async function servers(ctx: Context): Promise<Row[]> {
  const ids = (ctx.env.AZURE_SERVERS ?? '').split(',').map((s) => s.trim()).filter((s) => /^\/subscriptions\/[\w-]+\/resourceGroups\/[\w.()-]+\/providers\/Microsoft\.App\/containerApps\/[\w-]+$/.test(s));
  if (!ids.length || !azureSignIn(ctx.env)) {
    return [{ key: 'servers', name: 'Servers (Azure)', state: 'not_set_up', note: 'This server has no sign-in that may read processor and memory.' }];
  }
  let token: Promise<string> | undefined;
  return Promise.all(ids.map((id) => timed(id, `Server ${id.split('/').pop()}`, () => server(ctx, id, () => (token ??= azureToken(ctx))))));
}

const BUILDS: Record<string, string> = {
  'deploy-dev.yml': 'Release to dev',
  'deploy-staging.yml': 'Release to live',
  'ci.yml': 'Tests',
  'codeql.yml': 'Security scan',
  'mobile-update.yml': 'App update',
};

/** The repository is public, so its build results need no key. */
export async function builds(ctx: Context): Promise<Row[]> {
  const { workflow_runs: runs } = await json(ctx, 'https://api.github.com/repos/vimalsrinivasan1825-ui/Influnet/actions/runs?per_page=100', {
    headers: { 'User-Agent': 'status-check', Accept: 'application/vnd.github+json' },
  });
  if (!Array.isArray(runs)) throw new Error('unreadable');
  return Object.entries(BUILDS).flatMap(([file, name]): Row[] => {
    // Newest first already. A cancelled one says nothing about the code.
    const run = runs.find((r: any) => r.path === `.github/workflows/${file}` && !['cancelled', 'skipped'].includes(r.conclusion));
    if (!run) return [];
    const at = new Date(run.updated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    const done = run.status === 'completed';
    const good = run.conclusion === 'success';
    return [{
      key: file, name, state: !done || good ? 'working' : 'problem',
      note: done ? `The last one ${good ? 'worked' : 'failed'}, ${at}.` : `Running since ${at}.`,
    }];
  });
}

export async function readLive(ctx: Context): Promise<LiveChecks> {
  const [services, sites, azure, github] = await Promise.all([
    readServices(ctx),
    Promise.all(SITES.map(([host, name]) => timed(host, name, () => site(ctx, host, name)))),
    servers(ctx),
    builds(ctx).catch((): Row[] => [{ key: 'builds', name: 'Builds (GitHub)', state: 'could_not_check' }]),
  ]);
  return { checked_at: ctx.now.toISOString(), services, sites, servers: azure, builds: github };
}

/** One minute, so pressing the button again and again asks nobody twice. */
const KEEP_MS = 60_000;
let last: { at: number; answer: Promise<LiveChecks> } | null = null;

export function liveChecks(admin: SupabaseClient): Promise<LiveChecks> {
  if (last && Date.now() - last.at < KEEP_MS) return last.answer;
  const mine = { at: Date.now(), answer: serviceContext(admin).then((ctx) => readLive({ ...ctx, quick: true })) };
  last = mine;
  mine.answer.catch(() => { if (last === mine) last = null; });
  return mine.answer;
}
