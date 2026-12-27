import { beforeEach, describe, expect, it, vi } from 'vitest';

const receipts = vi.hoisted(() => vi.fn());
const disabled = vi.hoisted(() => vi.fn());
vi.mock('@/lib/expo-push', () => ({ getExpoReceipts: receipts }));
vi.mock('@/lib/service-client', () => ({ serviceRoleClient: () => ({ from: () => ({ update: () => ({ in: async (_c: string, t: string[]) => disabled(t) }) }) }) }));
import { pushOutcome } from '@/lib/push-outcome';

const ok = (token: string) => ({ token, ticket: { status: 'ok' as const, id: `id-${token}` } });
const bad = (token: string, error: string) => ({ token, ticket: { status: 'error' as const, details: { error } } });
const gone = { status: 'error', details: { error: 'DeviceNotRegistered' } };

describe('what an admin is told about a push', () => {
  beforeEach(() => { receipts.mockReset().mockResolvedValue({}); disabled.mockReset(); });

  it('says so when there is no phone, or nothing could be tried', async () => {
    expect(await pushOutcome([], 0)).toMatch(/no phone with notifications/);
    expect(await pushOutcome(null, 0)).toMatch(/could not be sent/);
  });
  it('names a missing push key', async () => {
    expect(await pushOutcome([bad('a', 'InvalidCredentials')], 0)).toMatch(/push key for this app is missing/);
  });
  it('counts only phones that took it, and switches off an old install', async () => {
    receipts.mockResolvedValue({ 'id-new': { status: 'ok' }, 'id-old': gone });
    expect(await pushOutcome([ok('new'), ok('old')], 0)).toBe('Google or Apple accepted it for their phone.');
    expect(disabled).toHaveBeenCalledWith(['old']);
  });
  it('does not claim success while the answer is still out', async () => {
    expect(await pushOutcome([ok('a')], 0)).toMatch(/has not confirmed/);
    receipts.mockRejectedValue(new Error('down'));
    expect(await pushOutcome([ok('a')], 0)).toMatch(/has not confirmed/);
  });
  it('says the app is gone when every phone is an old install', async () => {
    receipts.mockResolvedValue({ 'id-a': gone });
    expect(await pushOutcome([ok('a')], 0)).toMatch(/no longer have the app/);
  });
});
