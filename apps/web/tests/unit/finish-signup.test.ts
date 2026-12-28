import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  metadata: {} as Record<string, unknown>,
  rpc: vi.fn(),
  phone: vi.fn(),
  otp: vi.fn(),
  upsert: vi.fn(async (_row: any, _opts?: any) => ({ error: null })),
  remove: vi.fn(async (_c: string, _v: string) => ({ error: null })),
}));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', user_metadata: h.metadata } }, error: null }) },
    rpc: h.rpc,
    from: () => {
      const q: any = {};
      for (const k of ['select', 'eq', 'delete', 'update']) q[k] = () => q;
      q.maybeSingle = async () => ({ data: null, error: null });
      q.then = (ok: any) => ok({ data: null, error: null });
      return q;
    },
  }),
}));
vi.mock('@/lib/supabase/service', () => ({
  serviceRoleClient: () => ({ from: () => ({ upsert: h.upsert, delete: () => ({ eq: h.remove }) }) }),
}));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/phone-otp', () => ({
  phoneOtpEnabled: () => true, validatePhoneVerification: h.phone, callPhoneOtpFunction: h.otp,
}));
vi.mock('@/lib/email/policy', () => ({ deliverEmail: async () => ({}) }));
vi.mock('@/lib/analytics-server', () => ({ captureServer: () => {} }));
vi.mock('@/lib/instagram-verify-later', () => ({ rememberVerifyLater: async () => {} }));

import { POST as register } from '@/app/api/auth/register/route';
import { POST as check } from '@/app/api/phone-otp/check/route';
import { POST as verify } from '@/app/api/phone-otp/verify/route';

const TOKEN = '11111111-1111-4111-8111-111111111111';
const post = (route: (r: Request) => Promise<Response>, body: unknown) =>
  route(new Request('http://x/', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify(body) }));
const answers = {
  role: 'influencer', name: 'Asha', username: 'asha', phone: '+919876543210',
  instagramHandle: 'asha.ig', termsAccepted: true, ageConfirmed: true, termsVersion: '2026-09',
};

beforeEach(() => {
  vi.clearAllMocks();
  h.metadata = { ...answers };
  h.phone.mockResolvedValue({ ok: true, phoneE164: '+919876543210' });
  h.rpc.mockResolvedValue({ data: { ok: true }, error: null });
});

describe('finishing a signup whose login already exists', () => {
  it('says the phone code ran out, and makes nothing', async () => {
    h.phone.mockResolvedValue({ ok: false, error: 'expired' });
    const res = await post(register, {});
    expect(res.status).toBe(403);
    expect((await res.json()).reason).toBe('phone_unverified');
    expect(h.rpc).not.toHaveBeenCalledWith('register_profile', expect.anything());
  });

  it('finishes with the saved answers and a fresh code', async () => {
    const res = await post(register, { phone: '9876543210', phoneVerificationToken: TOKEN });
    expect(res.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith('register_profile', {
      payload: expect.objectContaining({ username: 'asha', instagramHandle: 'asha.ig', phone: '+919876543210' }),
    });
    expect(h.remove).toHaveBeenCalledWith('phone', '+919876543210');
  });

  it('names a missing Instagram, then takes one', async () => {
    delete h.metadata.instagramHandle;
    expect((await (await post(register, { phoneVerificationToken: TOKEN })).json()).reason).toBe('no_social_handle');
    expect((await post(register, { phoneVerificationToken: TOKEN, instagramHandle: 'late.ig' })).status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith('register_profile', {
      payload: expect.objectContaining({ instagramHandle: 'late.ig' }),
    });
  });

  it('names a username taken since', async () => {
    h.rpc.mockImplementation(async (name: string) =>
      name === 'register_profile' ? { data: null, error: { message: 'Username already taken' } } : { data: {}, error: null });
    const res = await post(register, { phoneVerificationToken: TOKEN });
    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe('username_taken');
  });

  it('takes no other detail from a partial body', async () => {
    await post(register, { phoneVerificationToken: TOKEN, name: 'Someone else', approvalStatus: 'approved' });
    const call = h.rpc.mock.calls.find((c) => c[0] === 'register_profile')!;
    expect(call[1].payload.name).toBe('Asha');
    expect(call[1].payload).not.toHaveProperty('approvalStatus');
  });
});

describe('asking about the phone code before the login is made', () => {
  it('answers valid, not valid, and "could not ask"', async () => {
    expect(await (await post(check, { phone: 'x', token: TOKEN })).json()).toEqual({ valid: true });
    h.phone.mockResolvedValue({ ok: false, error: 'expired' });
    expect(await (await post(check, { phone: 'x', token: TOKEN })).json()).toEqual({ valid: false });
    h.phone.mockResolvedValue({ ok: false, error: 'db down', unknown: true });
    expect((await post(check, { phone: 'x', token: TOKEN })).status).toBe(503);
  });
});

describe('keeping the email of someone who may drop off', () => {
  const body = { phone: '98765 43210', otp: '123456', providerSessionId: 's', signup: { email: ' Asha@X.in ', name: 'Asha', role: 'admin' } };
  it('saves it once the code matched, with a role it knows', async () => {
    h.otp.mockResolvedValue({ status: 200, data: { verified: true } });
    await post(verify, body);
    expect(h.upsert.mock.calls[0][0]).toMatchObject({ phone: '+919876543210', email: 'asha@x.in', role: null });
  });
  it('saves nothing on a wrong code', async () => {
    h.otp.mockResolvedValue({ status: 400, data: { error: 'Incorrect code' } });
    await post(verify, body);
    expect(h.upsert).not.toHaveBeenCalled();
  });
});
