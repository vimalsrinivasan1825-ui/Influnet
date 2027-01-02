import { beforeEach, describe, expect, it, vi } from 'vitest';

const receipts: Record<string, unknown> = {};
vi.mock('@/lib/expo-push', () => ({ EXPO_RECEIPT_BATCH: 1000, getExpoReceipts: async () => receipts }));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn() } }));

import { noteAlertPush, readAlertReceipts } from '@/lib/alert-pushes';
import { alertPushText } from '@/lib/alert-push-text';

let rows: unknown[] = [];
const inserted: any[] = [];
const updated: { table: string; patch: any; key: unknown }[] = [];
const sb = {
  from: (table: string) => {
    const q: any = { insert: async (r: unknown) => { inserted.push(r); return { error: null }; } };
    for (const m of ['select', 'not', 'lt', 'gt', 'order']) q[m] = () => q;
    q.limit = async () => ({ data: rows, error: null });
    q.update = (patch: any) => { const done = async (_c: string, key: unknown) => { updated.push({ table, patch, key }); return { error: null }; }; return { eq: done, in: done }; };
    return q;
  },
} as any;
const row = (id: string, ...tickets: string[]) => ({ notification_id: id, tickets: tickets.map((t) => ({ id: t, token: `phone-${t}` })) });

beforeEach(() => {
  inserted.length = 0;
  updated.length = 0;
  for (const k of Object.keys(receipts)) delete receipts[k];
});

describe('what became of an instant alert', () => {
  it('says why when no phone could be tried', async () => {
    await noteAlertPush(sb, 'n', 'u', null);
    await noteAlertPush(sb, 'n', 'u', []);
    await noteAlertPush(sb, 'n', 'u', [{ token: 'p', ticket: { status: 'error', details: { error: 'DeviceNotRegistered' } } }]);
    expect(inserted.map((r) => [r.phones, r.tickets, r.failed])).toEqual([
      [0, null, 'Phone alerts were switched off or not working.'],
      [0, null, 'They have no phone with notifications on.'],
      [0, null, 'Their phone did not take it (DeviceNotRegistered).'],
    ]);
  });

  it('never lets a database problem reach the alert', async () => {
    await expect(noteAlertPush({ from: () => { throw new Error('no table'); } } as any, 'n', 'u', [])).resolves.toBeUndefined();
  });

  it('keeps what Google or Apple said, asks again when they have not, and switches a dead phone off', async () => {
    rows = [row('arrived', 'a', 'b'), row('waiting', 'c'), row('gone', 'd')];
    receipts.a = { status: 'ok' };
    receipts.d = { status: 'error', details: { error: 'DeviceNotRegistered' } };
    expect(await readAlertReceipts(sb)).toBe(1);
    const of = (key: string) => updated.find((u) => u.key === key)?.patch;
    expect(of('arrived')).toMatchObject({ tickets: null, delivered_at: expect.any(String) });
    expect(of('waiting')).toBeUndefined();
    expect(of('gone')).toMatchObject({ tickets: null, failed: 'Their phone did not take it (DeviceNotRegistered).' });
    expect(updated.find((u) => u.table === 'push_devices')?.key).toEqual(['phone-d']);
  });

  it('reads plainly in the console', () => {
    const p = { notification_id: 'n', sent_at: new Date().toISOString(), phones: 1, delivered_at: null, failed: null };
    expect(alertPushText(undefined)).toBe('phone: not recorded');
    expect(alertPushText(p)).toBe('phone: sent, waiting for an answer');
    expect(alertPushText({ ...p, sent_at: '2026-01-01T00:00:00Z' })).toBe('phone: sent, never confirmed');
    expect(alertPushText({ ...p, delivered_at: p.sent_at })).toBe('phone: accepted by Apple or Google');
  });
});
