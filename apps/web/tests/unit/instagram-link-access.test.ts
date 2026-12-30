/**
 * The link checks are report only. This proves no path in them can change what a
 * creator can see or do: they write to their own tables and nothing else, add no
 * trigger, and replace no function that already exists.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..', '..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const MINE = '253_instagram_link_checks.sql';
const own = /^instagram_(link_(settings|status|checks|runs)|lookup_spend)$/;

const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const sql = read(`supabase/migrations/${MINE}`).replace(/--.*$/gm, '');

const code = [
  'apps/web/src/lib/instagram-link.ts',
  'apps/web/src/lib/instagram-link-batch.ts',
  'apps/web/src/lib/instagram-link-spend.ts',
  'apps/web/src/app/api/cron/instagram-links/route.ts',
  'apps/web/src/app/api/admin/verifications/link-checks/route.ts',
  'apps/web/src/components/dashboard/admin/link-checks.tsx',
];

describe('migration 253', () => {
  it('writes only to its own tables', () => {
    const targets = [...sql.matchAll(/(?<!\bDO\s)(?<!\bFOR\s)\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:public\.)?([a-z_]+)/gi)]
      .map((m) => m[1]);
    expect(targets.length).toBeGreaterThan(5);
    // The one other write: putting its clean-up on the nightly job's list (251).
    expect(targets.filter((t) => !own.test(t))).toEqual(['cleanup_steps']);
    expect(sql).toMatch(/INSERT INTO public\.cleanup_steps \(step, function_name\) VALUES \('instagram_link', 'instagram_link_purge'\)\s+ON CONFLICT DO NOTHING/);
  });

  it('adds no trigger and alters or drops nothing that exists', () => {
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?TRIGGER|CREATE\s+POLICY|\bDROP\s|\bTRUNCATE\s/i);
    // The only ALTER is switching row security on for its own tables.
    expect(sql.match(/ALTER\s+TABLE[^;']*/gi)).toEqual(['ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY']);
  });

  it('replaces no existing function', () => {
    const made = (text: string) => [...text.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z_0-9]+)/gi)].map((m) => m[1]);
    const earlier = new Set(readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql') && f < MINE)
      .flatMap((f) => made(readFileSync(join(MIGRATIONS, f), 'utf8'))));
    expect(made(sql).length).toBeGreaterThan(8);
    expect(made(sql).filter((f) => earlier.has(f))).toEqual([]);
  });

  it('has no mode that acts on anybody', () => {
    expect(sql).toContain("CHECK (mode IN ('off', 'report'))");
    expect(sql).toContain("mode            TEXT NOT NULL DEFAULT 'off'");
    expect(sql).toContain('paid_on         BOOLEAN NOT NULL DEFAULT FALSE');
  });
});

describe('the server code', () => {
  it.each(code)('%s calls only the link functions and writes only the link tables', (path) => {
    const text = read(path);
    const rpcs = [...text.matchAll(/\.rpc\(\s*['"]([a-z_]+)/g)].map((m) => m[1]);
    expect(rpcs.filter((r) => !r.startsWith('instagram_link_'))).toEqual([]);
    const tables = [...text.matchAll(/\.from\(\s*['"]([a-z_-]+)/g)].map((m) => m[1]);
    expect(tables.filter((t) => !own.test(t))).toEqual([]);
  });
});
