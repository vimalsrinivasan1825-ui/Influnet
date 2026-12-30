import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Supabase refuses an UPDATE or DELETE with no WHERE when it comes through the
 * API, even inside a function (21000, 2026-12-30). A plain Postgres does not, so
 * nothing run locally shows it. Checks each function as its last migration left it.
 */
const DIR = path.resolve(__dirname, '../../../../supabase/migrations');

function bareWrites(sql: string): string[] {
  return sql
    .replace(/--[^\n]*/g, '')
    .split(';')
    .map((s) => /\b(?:UPDATE\s+(?:public\.)?\w+\s+(?:(?!SET\b)\w+\s+)?SET\b|DELETE\s+FROM\s)[\s\S]*/i.exec(s)?.[0] ?? '')
    .filter((s) => s && !/\bWHERE\b/i.test(s));
}

describe('database functions called through the API', () => {
  it('spots a write with no WHERE', () => {
    expect(bareWrites('BEGIN UPDATE public.a SET b = 1; END')).toHaveLength(1);
    expect(bareWrites('BEGIN DELETE FROM public.a; END')).toHaveLength(1);
    expect(bareWrites('BEGIN UPDATE public.a x SET b = 1 WHERE id; END')).toHaveLength(0);
  });

  it('never update or delete without a WHERE', () => {
    const last = new Map<string, { file: string; body: string }>();
    for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = fs.readFileSync(path.join(DIR, file), 'utf8');
      for (const m of sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION\s+(?:public\.)?(\w+)\s*\([\s\S]*?AS\s+(\$\w*\$)([\s\S]*?)\2/gi)) {
        last.set(m[1], { file, body: m[3] });
      }
    }
    expect(last.size).toBeGreaterThan(100);
    const bad = [...last].flatMap(([name, { file, body }]) => bareWrites(body).map(() => `${file}: ${name}`));
    expect(bad).toEqual([]);
  });
});
