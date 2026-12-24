import { describe, expect, it } from 'vitest';
import { planFeatures, planMeters, type Entitlements } from '@influnet/core';

const free = {
  applicationsPerWeek: 10,
  profileViewers: 5,
  contactReveals: 5,
  portfolioItems: 5,
  peerRequestsPerMonth: 10,
  invoicesPerMonth: 10,
  pinnedChats: 3,
} as Entitlements['freeLimits'];

describe('what the plan screens promise', () => {
  it('sells creators nothing that only brands do', () => {
    const all = [...planFeatures(free).free, ...planFeatures(free).pro].join(' ');
    expect(all).not.toMatch(/browse|filter creators|look up|run campaigns|demographics|export/i);
  });

  it('takes its numbers from the server and drops a limit that is switched off', () => {
    expect(planFeatures(free).free).toContain('Apply to 10 campaigns a week');
    const off = planFeatures({ ...free, applicationsPerWeek: null });
    expect([...off.free, ...off.pro].join(' ')).not.toMatch(/campaigns/);
  });

  it('draws a usage bar only where there is a limit', () => {
    const usage = { applicationsThisWeek: 2, contactReveals: 0, portfolioItems: 5, invoicesThisMonth: 1 } as Entitlements['usage'];
    expect(planMeters({ limits: { ...free, invoicesPerMonth: null }, usage }).map((m) => m.used)).toEqual([2, 0, 5]);
  });
});
