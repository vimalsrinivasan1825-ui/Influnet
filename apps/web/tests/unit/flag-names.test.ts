import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { FLAG_KEYS, VENDOR_KEYS } from '@/lib/feature-flags';

/** A switch the database does not know can never be turned on (found with quiet_push, 2026-12-31). */
it('the newest list of switch names in the database has every switch', () => {
  const dir = join(process.cwd(), '../../supabase/migrations');
  const lists = readdirSync(dir).sort().flatMap((f) =>
    [...readFileSync(join(dir, f), 'utf8').matchAll(/ADD CONSTRAINT feature_flags_key_known\s+CHECK \(key IN \(([\s\S]*?)\)\)/g)].map((m) => m[1]));
  expect(lists.length).toBeGreaterThan(0);
  expect([...FLAG_KEYS, ...VENDOR_KEYS].filter((k) => !lists.at(-1)!.includes(`'${k}'`))).toEqual([]);
});
