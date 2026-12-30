import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VERIFY_GUIDE_STEPS, verifyGuideBeats, verifyGuideHtml, verifyGuideTimes } from '@influnet/core';

const read = (p: string) => readFileSync(join(__dirname, '../../../..', p), 'utf8');

describe('an Instagram name belongs to whoever proves it (migration 246)', () => {
  const sql = read('supabase/migrations/246_handle_belongs_to_who_proves_it.sql');

  it('lets go of the name only on a proven claim, and never touches the owner or a brand', () => {
    expect(sql).toContain("NEW.status = 'verified'");
    expect(sql).toContain('ip.user_id <> NEW.user_id');
    expect(sql).not.toContain('UPDATE public.business_profiles');
  });

  it('keeps its functions away from clients', () => {
    const list = sql.slice(sql.lastIndexOf('FOREACH f IN ARRAY'));
    for (const fn of ['instagram_locked', 'release_proven_instagram', 'take_lost_instagram', 'creator_setup_state']) expect(list).toContain(`'${fn}(`);
  });

  it('tells people on both ways of verifying', () => {
    expect(read('apps/web/src/app/api/verification/ownership/route.ts')).toContain('tellLostInstagram(normHandle)');
    expect(read('apps/web/src/app/api/verification/route.ts')).toContain('tellLostInstagram(igHandle)');
  });
});

describe('the verify guide', () => {
  const make = (over = {}) => verifyGuideHtml({ phone: 'ios', link: 'https://influnet.in/neha', handle: 'neha', name: 'Neha', ...over });

  it('has something on screen for every place it looks at or taps', () => {
    for (const phone of ['ios', 'android'] as const) {
      const html = make({ phone });
      for (const [name, screen, , , look, tap] of verifyGuideBeats(phone)) {
        expect(html, name).toContain(`data-s="${screen}"`);
        for (const id of [look, tap]) if (id) expect(html, `${phone} ${name}`).toContain(`id="${id}"`);
      }
      const { starts, total } = verifyGuideTimes(phone);
      expect(starts.length).toBe(VERIFY_GUIDE_STEPS.length);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
      expect(total).toBeLessThan(45_000);
    }
  });

  it('writes what people typed as text, never as page code', () => {
    const html = make({ name: '<img src=x onerror=alert(1)>', handle: '"><script>1</script>', avatarUrl: 'javascript:alert(1)' });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('"><script>1');
    expect(html).not.toContain('javascript:alert');
  });

  it('is a script the browser can read', () => {
    const html = make();
    const open = html.indexOf('<script>');
    const close = html.lastIndexOf('</script>');
    expect(open).toBeGreaterThan(-1);
    expect(close).toBeGreaterThan(open);
    const js = html.slice(open + '<script>'.length, close);
    expect(js.trim()).not.toBe('');
    expect(() => new Function(js)).not.toThrow();
  });
});
