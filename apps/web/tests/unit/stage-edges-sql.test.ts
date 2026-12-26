/**
 * project_stage_edges() in SQL is a copy of STAGE_FLOWS, and the trigger that
 * reads it refuses any move it does not list (migration 222). If someone adds or
 * reroutes a stage in packages/core alone, honest projects would get stuck, so
 * the two are compared here. A later migration that replaces the function wins.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STAGE_FLOWS } from '@influnet/core';

const dir = join(__dirname, '../../../../supabase/migrations');
const sql = readdirSync(dir).sort().map((f) => readFileSync(join(dir, f), 'utf8'))
  .filter((t) => t.includes('FUNCTION public.project_stage_edges()')).at(-1)!;
const body = sql.slice(sql.indexOf('FUNCTION public.project_stage_edges()')).split('$$')[1];
const inSql = [...body.matchAll(/\('(\w+)', '(\w+)', '(\w+)', '(\w+)', (TRUE|FALSE)\)/g)].map((m) => m.slice(1).join(' ')).sort();

const inCode = Object.entries(STAGE_FLOWS).flatMap(([key, flow]) =>
  Object.entries(flow.transitions).flatMap(([from, tos]) => tos.map((to) => {
    const leavesBy = to === 'project_completed' ? 'complete'
      : flow.nonSignoffStages.has(from) ? flow.actor[from] : 'both';
    return [key, from, to, leavesBy, flow.nonSkippableStages.has(from) ? 'FALSE' : 'TRUE'].join(' ');
  }))).sort();

describe('stage moves the database allows', () => {
  it('are exactly the ones in STAGE_FLOWS', () => {
    expect(inSql.length).toBeGreaterThan(0);
    expect(inSql).toEqual(inCode);
  });
});
