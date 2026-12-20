import { describe, it, expect } from 'vitest';
import { ProfileUpdateSchema, WORK_CATEGORIES } from '@influnet/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('work categories', () => {
  it('accepts every listed category and drops duplicates', () => {
    const r = ProfileUpdateSchema.safeParse({ work_categories: ['YouTube', 'Movies', 'YouTube'] });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.work_categories).toEqual(['YouTube', 'Movies']);
    expect(ProfileUpdateSchema.safeParse({ work_categories: [...WORK_CATEGORIES] }).success).toBe(true);
  });

  it('refuses anything outside the list', () => {
    expect(ProfileUpdateSchema.safeParse({ work_categories: ['Pottery'] }).success).toBe(false);
  });

  it('keeps the database CHECK in step with the shared list', () => {
    const sql = readFileSync(
      join(__dirname, '../../../../supabase/migrations/206_creator_work_categories.sql'),
      'utf8',
    );
    for (const c of WORK_CATEGORIES) expect(sql).toContain(`'${c}'`);
  });
});
