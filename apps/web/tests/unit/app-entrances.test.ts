import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { brandStartSteps } from '@influnet/core';

const mobile = path.resolve(__dirname, '../../../mobile');

describe('what a screen shows can never stay invisible', () => {
  // Reanimated 4.5 keeps the last value it drew and lays it over our own style. On a busy
  // launch that was opacity 0, so Home stayed white until the app was restarted.
  it('fades content in only through Enter/Appear, which use the phone\'s own animation', () => {
    const files = execFileSync('grep', ['-rlE', 'FadeIn(Down|Up|Left|Right)|opacity: p(rogress)?\\.value', 'app', 'components', '--include=*.tsx'], { cwd: mobile, encoding: 'utf8' }).trim().split('\n');
    // Small notes that float over a screen, never a screen's own content.
    expect(files.sort()).toEqual(['components/guides/guide-autorun-host.tsx', 'components/level-up/level-up-host.tsx']);
  });

  // On an iPhone a page that closes while a Modal is fading out can stay behind, empty and white.
  it('uses Overlay, not Modal, for a card whose button changes the page', () => {
    const files = execFileSync('grep', ['-rl', '<Modal', 'app', 'components', '--include=*.tsx'], { cwd: mobile, encoding: 'utf8' }).trim().split('\n');
    // These only close, or wait with afterWindow.
    expect(files.sort()).toEqual(['app/conversations/[id].tsx', 'components/bio-verify-guide-modal.tsx', 'components/project-job.tsx', 'components/verified-celebration.tsx']);
  });
});

describe("a business's first steps", () => {
  const creator = { user_id: 'u', username: 'maya', name: 'Maya', avatar_url: null };
  const now = (from: Parameters<typeof brandStartSteps>[0]) => brandStartSteps(from).steps.find((s) => s.state === 'now')?.key;
  it('moves on by itself', () => {
    expect(now(null)).toBe('creator');
    expect(now({ creator, sent: false })).toBe('request');
    expect(now({ creator, sent: false, request: { to: 'Maya', status: 'pending' } })).toBe('yes');
  });
  it('understands an older server, which only says the request went out', () => {
    expect(now({ creator, sent: true })).toBe('yes');
  });
  it('asks for another creator after a no', () => {
    expect(brandStartSteps({ creator: null, sent: false, request: { to: 'Maya', status: 'declined' } }).title).toBe('Try another creator');
  });
});
