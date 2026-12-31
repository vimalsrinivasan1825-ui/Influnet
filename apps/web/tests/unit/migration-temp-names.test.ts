import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** A release runs every waiting migration in one session, so a helper in pg_temp outlives its file (2026-12-31). */
it('no two migrations create the same temporary function without dropping it first', () => {
  const dir = join(process.cwd(), '../../supabase/migrations');
  const left = new Set<string>(), clashes: string[] = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, f), 'utf8');
    for (const [, verb, name] of sql.matchAll(/\b(CREATE|DROP) FUNCTION (?:IF EXISTS )?pg_temp\.(\w+)/gi)) {
      if (verb.toUpperCase() === 'DROP') left.delete(name);
      else {
        if (left.has(name)) clashes.push(`${f}: ${name}`);
        left.add(name);
      }
    }
  }
  expect(clashes).toEqual([]);
});
