import { describe, expect, it, vi } from 'vitest';
import { askWhere } from '@influnet/core';
import { openAndReturn } from '../../../mobile/lib/browser-return';

function phone() {
  const on = new Set<(s: string) => void>();
  return { on, says: (s: string) => on.forEach((f) => f(s)), addEventListener: (_: 'change', f: (s: string) => void) => { on.add(f); return { remove: () => void on.delete(f) }; } };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the page that saves the office location', () => {
  it('on Android waits until the person is back, not until the page opens', async () => {
    const app = phone();
    const back = vi.fn();
    const going = openAndReturn(async () => ({ type: 'opened' }), app).then(back);
    await settle();
    app.says('active'); // not back: it never left
    await settle();
    expect(back).not.toHaveBeenCalled();
    app.says('background');
    await settle();
    expect(back).not.toHaveBeenCalled();
    app.says('active');
    await going;
    expect(back).toHaveBeenCalledOnce();
    expect(app.on.size).toBe(0);
  });
  it('also when the app leaves before the browser has answered', async () => {
    const app = phone();
    await openAndReturn(async () => { app.says('background'); app.says('active'); return { type: 'opened' }; }, app);
  });
  it('on iPhone is done when the page is closed', async () => {
    await openAndReturn(async () => ({ type: 'cancel' }), phone());
  });
  it('stops listening when the page cannot open', async () => {
    const app = phone();
    await expect(openAndReturn(async () => { throw new Error('no browser'); }, app)).rejects.toThrow('no browser');
    expect(app.on.size).toBe(0);
  });
});

describe('asking a browser where it is', () => {
  const at = { coords: { latitude: 13, longitude: 80, accuracy: 900 } };
  it('takes the rough place when the exact one takes too long', async () => {
    const asked: boolean[] = [];
    const geo = { getCurrentPosition: (ok: (a: typeof at) => void, no: (e: { code: number }) => void, o: { enableHighAccuracy: boolean }) => { asked.push(o.enableHighAccuracy); if (o.enableHighAccuracy) no({ code: 3 }); else ok(at); } };
    expect(await askWhere(geo)).toBe(at);
    expect(asked).toEqual([true, false]);
  });
  it('does not ask twice when it is not allowed', async () => {
    const ask = vi.fn((_: unknown, no: (e: { code: number }) => void) => no({ code: 1 }));
    expect(await askWhere({ getCurrentPosition: ask })).toEqual({ code: 1 });
    expect(ask).toHaveBeenCalledOnce();
  });
});
