// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

/**
 * 2026-12-28: right after Pro was switched on, the Plan screen flipped between
 * Free and Pro several times a second. Two faults together: `refresh` was a new
 * function on every render, so the screen's "ask on focus" asked without end,
 * and server copies disagreed for a minute, so the answers alternated.
 */
const api = vi.hoisted(() => ({ get: null as any }));
// The app has its own copy of React; hooks need the one that draws them.
vi.mock('../../../mobile/node_modules/react/index.js', () => import('react'));
vi.mock('../../../mobile/lib/api', () => ({ endpoints: { getEntitlements: () => api.get() } }));
vi.mock('../../../mobile/lib/logger', () => ({ logger: { warn: () => {}, error: () => {} } }));

const HOOK = '../../../mobile/lib/use-entitlements';
const ANSWER = '../../../mobile/lib/plan-answer';
const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const plan = (tier: 'free' | 'pro', x: object = {}) => ({
  tier, status: tier === 'pro' ? 'active' : 'inactive', currentPeriodEnd: tier === 'pro' ? later(30) : null,
  graceUntil: null, subscriptionsEnabled: true, ...x,
});
const ok = (data: unknown) => ({ ok: true, status: 200, data });

describe('the plan does not flicker', () => {
  let m: any;
  beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.resetModules();
    vi.useFakeTimers();
    m = await import(/* @vite-ignore */ HOOK);
  });
  afterEach(() => {
    m.resetEntitlements();
    vi.useRealTimers();
  });
  const tier = () => m.useEntitlementsStore.getState().entitlements?.tier;

  it('a screen that refreshes on focus asks a couple of times, not for ever', async () => {
    let asked = 0;
    // Goes quiet after ten, so the old endless loop fails here instead of hanging.
    api.get = () => (++asked > 10 ? new Promise(() => {}) : Promise.resolve(ok(plan(asked % 2 ? 'pro' : 'free'))));
    const seen: string[] = [];
    function Screen() {
      const { refresh, isPro, entitlements } = m.useEntitlements();
      // What useFocusEffect(useCallback(() => refresh(), [refresh])) comes down to.
      useEffect(() => { void refresh(); }, [refresh]);
      if (entitlements) seen.push(isPro ? 'pro' : 'free');
      return null;
    }
    const root = createRoot(document.createElement('div'));
    await act(async () => { root.render(createElement(Screen)); });
    for (let i = 0; i < 20; i++) await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(asked).toBeLessThanOrEqual(2);
    expect(new Set(seen)).toEqual(new Set(['pro']));
    await act(async () => root.unmount());
  });

  it('keeps Pro through old "free" answers, then believes one that lasts', async () => {
    const { load } = m.useEntitlementsStore.getState();
    api.get = async () => ok(plan('free'));
    await load({ force: true });
    expect(tier()).toBe('free');
    api.get = async () => ok(plan('pro'));
    await load({ force: true });
    expect(tier()).toBe('pro');
    api.get = async () => ok(plan('free'));
    await load({ force: true });
    expect(tier()).toBe('pro');
    // Nobody has to ask again: it checks by itself once the copies agree.
    await vi.advanceTimersByTimeAsync(80_000);
    expect(tier()).toBe('free');
  });

  it("never gives one account's late answer to the next", async () => {
    let answer!: (v: unknown) => void;
    api.get = () => new Promise((r) => { answer = r; });
    const asked = m.useEntitlementsStore.getState().load();
    m.resetEntitlements();
    answer(ok(plan('pro')));
    await asked;
    expect(tier()).toBeUndefined();
    api.get = async () => ok(plan('free'));
    await m.useEntitlementsStore.getState().load();
    expect(tier()).toBe('free');
  });

  it('ends a plan that has run out at once, and never swaps a known plan for "unknown"', async () => {
    const { keepHeldPlan, isSwitchingOn } = await import(/* @vite-ignore */ ANSWER);
    const now = Date.now();
    expect(keepHeldPlan(plan('pro', { currentPeriodEnd: later(-1) }), plan('free'), now, now)).toBe(false);
    expect(keepHeldPlan(plan('pro', { currentPeriodEnd: later(-1), graceUntil: later(2) }), plan('free'), now, now)).toBe(true);
    expect(keepHeldPlan(plan('pro'), plan('free', { status: 'unknown' }), 0, now)).toBe(true);
    expect(keepHeldPlan(null, plan('free', { status: 'unknown' }), 0, now)).toBe(false);
    const approved = { status: 'approved', handled_at: new Date(now - 5_000).toISOString() };
    expect(isSwitchingOn(approved, false, now)).toBe(true);
    expect(isSwitchingOn(approved, true, now)).toBe(false);
    expect(isSwitchingOn({ ...approved, handled_at: later(-20) }, false, now)).toBe(false);
  });
});
