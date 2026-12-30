import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** When the app says the Influnet link is gone, and which pop-ups wait for it (apps/mobile/lib/link-removed.ts). */
const saved = vi.hoisted(() => new Map<string, string>());
const user = vi.hoisted(() => ({ id: 'u1' }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async (k: string) => saved.get(k) ?? null, setItem: async (k: string, v: string) => void saved.set(k, v) },
}));
vi.mock('../../../mobile/lib/app-cards', async () => {
  const { create } = await import('zustand');
  return { useAppCards: create(() => ({ userId: user.id, setup: null, fresh: false, card: null })) };
});

// Variables, so the web type check does not follow them into the mobile app.
const FILE = '../../../mobile/lib/link-removed';
const CARDS = '../../../mobile/lib/app-cards';
const HOUR = 3600_000;
const gone = (state = 'removed') => ({ link: { state, handle: 'asha', days_left: 5 } });

describe('the missing link pop-up', () => {
  let m: any, cards: any;
  const settle = () => vi.advanceTimersByTimeAsync(1);
  const answer = async (setup: unknown, fresh = true) => { cards.setState({ setup, fresh }); await settle(); };
  const state = () => m.useLinkRemoved.getState();

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    saved.clear();
    m = await import(/* @vite-ignore */ FILE);
    cards = ((await import(/* @vite-ignore */ CARDS)) as any).useAppCards;
  });
  afterEach(() => vi.useRealTimers());

  it('says nothing when the link is there', async () => {
    await answer({ link: null });
    expect(state().due).toBeNull();
  });

  it('shows once a day, not at every opening', async () => {
    await answer(gone());
    expect(state()).toMatchObject({ due: { state: 'removed' }, sure: true });
    m.linkPopupShown();
    m.closeLinkPopup();
    await answer(gone());
    expect(state().due).toBeNull();
    await vi.advanceTimersByTimeAsync(21 * HOUR);
    await answer(gone());
    expect(state().due).not.toBeNull();
  });

  it('says so at once when the verification ends, then every three days', async () => {
    await answer(gone());
    m.linkPopupShown();
    m.closeLinkPopup();
    await answer(gone('paused'));
    expect(state().due.state).toBe('paused');
    m.linkPopupShown();
    m.closeLinkPopup();
    await vi.advanceTimersByTimeAsync(30 * HOUR);
    await answer(gone('paused'));
    expect(state().due).toBeNull();
  });

  it('never goes on the screen from the copy kept on the phone, and frees the others if no answer comes', async () => {
    await answer(gone(), false);
    expect(state()).toMatchObject({ sure: false });
    expect(state().due).not.toBeNull();
    await vi.advanceTimersByTimeAsync(6100);
    expect(state().due).toBeNull();
  });

  it('is still due when something took its place before it could be read, and not after', async () => {
    await answer(gone());
    m.linkPopupShown();
    await vi.advanceTimersByTimeAsync(300);
    m.linkPopupAway();
    expect(state()).toMatchObject({ up: false, sure: true, due: { state: 'removed' } });
    await answer(gone());
    expect(state().due).not.toBeNull();
    m.linkPopupShown();
    await vi.advanceTimersByTimeAsync(2000);
    m.linkPopupAway();
    expect(state()).toMatchObject({ up: false, due: null });
    await answer(gone());
    expect(state().due).toBeNull();
  });

  it('stays up when the server answers again, and goes when the link is back', async () => {
    await answer(gone());
    m.linkPopupShown();
    await answer(gone());
    expect(state()).toMatchObject({ up: true });
    expect(state().due).not.toBeNull();
    await answer({ link: null });
    expect(state()).toMatchObject({ up: false, due: null });
  });
});
