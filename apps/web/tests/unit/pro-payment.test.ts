import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Collecting the money for a Pro request (migration 236), from card to receipt
 * to approval, against a small in-memory stand-in for the tables. What matters:
 * a receipt never gives Pro, only the team does; a paid request cannot be lost
 * or withdrawn; and only a super admin decides where the money goes.
 */
type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
const caller = { id: 'admin-1', role: 'admin', isSuper: false };
const notifyUser = vi.fn(async (_: Row) => true);
const rpc = vi.fn(async (_fn: string, _args: Row): Promise<{ data: any; error: any }> => ({ data: null, error: null }));

function table(name: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null;
  const run = () => {
    const rows = (db[name] ?? []).filter((r) => filters.every((f) => f(r)));
    if (patch) rows.forEach((r) => Object.assign(r, patch));
    return rows.map((r) => ({ ...r }));
  };
  const add = (f: (r: Row) => boolean) => { filters.push(f); return q; };
  const q: any = {
    select: () => q, order: () => q, limit: () => q,
    eq: (k: string, v: unknown) => add((r) => r[k] === v),
    in: (k: string, v: unknown[]) => add((r) => v.includes(r[k])),
    is: (k: string, v: unknown) => add((r) => (r[k] ?? null) === v),
    not: (k: string, _op: string, v: unknown) => add((r) => (r[k] ?? null) !== v),
    update: (p: Row) => { patch = p; return q; },
    upsert: async (p: Row) => { db[name] = [p]; return { error: null }; },
    insert: async (p: Row) => { (db[name] ??= []).push(p); return { error: null }; },
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    single: async () => ({ data: run()[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) => { const data = run(); return ok({ data, count: data.length, error: null }); },
  };
  return q;
}
const client = {
  auth: {
    getUser: async () => ({ data: { user: { id: caller.id, email: 'x@test.com' } }, error: null }),
    getClaims: async () => ({ data: { claims: { sub: caller.id, role: 'authenticated', email: 'x@test.com' } }, error: null }),
  },
  from: table,
  rpc,
  storage: { from: () => ({
    createSignedUploadUrl: async (path: string) => ({ data: { path, signedUrl: `https://up.test/${path}` }, error: null }),
    createSignedUrls: async (paths: string[]) => ({ data: paths.map((path) => ({ path, signedUrl: `https://see.test/${path}` })), error: null }),
  }) },
};
vi.mock('@supabase/supabase-js', () => ({ createClient: () => client }));
vi.mock('@/lib/notify', () => ({ notifyUser }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/observability', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: async () => null }));

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';

const { isPayToken, newPayToken, proPaymentStep, UPI_ID, upiLink } = await import('@/lib/payments/pro-payment');
const { __resetIdentityCache } = await import('@/lib/api');
const requests = await import('@/app/api/admin/subscriptions/requests/route');
const details = await import('@/app/api/admin/subscriptions/payment-details/route');
const pay = await import('@/app/api/pay/[token]/route');
const receipt = await import('@/app/api/pay/[token]/receipt/route');
const mine = await import('@/app/api/billing/requests/route');

const ID = '11111111-1111-4111-8111-111111111111';
const call = async (fn: (...a: any[]) => Promise<Response>, path: string, body?: unknown, token?: string, method = 'POST') => {
  const res = await fn(
    new Request(`https://app.test${path}`, {
      method: body === undefined ? 'GET' : method, headers: { Authorization: 'Bearer t', host: 'app.test' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    token ? { params: Promise.resolve({ token }) } : undefined,
  );
  return { status: res.status, body: await res.json() };
};
const patch = (body: Row) => call(requests.PATCH, '/api/admin/subscriptions/requests', { id: ID, ...body }, undefined, 'PATCH');
const row = () => db.subscription_requests[0];
const send = async () => (await patch({ action: 'send_card', amount_paise: 99900 })).body.pay_path.split('/').pop() as string;

beforeEach(() => {
  vi.clearAllMocks();
  __resetIdentityCache();
  Object.assign(caller, { id: 'admin-1', role: 'admin', isSuper: false });
  db.profiles = [
    { id: 'admin-1', role: 'admin', name: 'Admin', is_super_admin: false },
    { id: 'boss', role: 'admin', name: 'Boss', is_super_admin: true },
    { id: 'asha', role: 'influencer', name: 'Asha Rao', email: 'a@test.com', phone: '9000000000' },
  ];
  db.admin_members = [
    { user_id: 'admin-1', tier: 'admin', permissions: { subscribers: 'manage' }, hidden_fields: [], disabled_at: null },
    { user_id: 'viewer', tier: 'staff', permissions: { subscribers: 'view' }, hidden_fields: [], disabled_at: null },
  ];
  db.subscription_requests = [{ id: ID, user_id: 'asha', months: 1, status: 'pending', pay_token: null, payment_sent_at: null, receipt_at: null }];
  db.pro_payment_details = [{ id: true, upi_id: 'influnet@okbank', payee_name: 'Influnet & Co', bank_details: null }];
  db.billing_settings = [{ pro_price_paise: 99900 }];
  db.admin_audit_log = [];
});

describe('the helpers', () => {
  it('writes a UPI link every app can read', () => {
    const link = upiLink({ upiId: 'influnet@okbank', payeeName: 'Influnet & Co', amountPaise: 99950, note: 'Influnet Pro' });
    expect(link).toBe('upi://pay?pa=influnet@okbank&pn=Influnet%20%26%20Co&am=999.50&cu=INR&tn=Influnet%20Pro');
    // Only the ID keeps a plain @, and nothing in a name can add a second amount.
    expect(upiLink({ upiId: 'influnet@okbank', payeeName: 'A@B&am=1', amountPaise: 100, note: 'x@y' }))
      .toBe('upi://pay?pa=influnet@okbank&pn=A%40B%26am%3D1&am=1.00&cu=INR&tn=x%40y');
  });
  it('knows a UPI ID from an email', () => {
    expect(['influnet@okbank', '9876543210@ybl', 'a.b-c@upi'].every((v) => UPI_ID.test(v))).toBe(true);
    expect(['influnet', 'a@b.com', 'a b@upi', '@upi'].some((v) => UPI_ID.test(v))).toBe(false);
  });
  it('makes tokens it accepts, and different every time', () => {
    const [a, b] = [newPayToken(), newPayToken()];
    expect(isPayToken(a) && isPayToken(b) && a !== b).toBe(true);
    expect(isPayToken('../../etc/passwd')).toBe(false);
  });
  it('says whose move it is', () => {
    const at = '2026-12-28T00:00:00Z';
    expect(proPaymentStep({ status: 'pending', payment_sent_at: null, receipt_at: null })).toBe('none');
    expect(proPaymentStep({ status: 'contacted', payment_sent_at: at, receipt_at: null })).toBe('pay');
    expect(proPaymentStep({ status: 'contacted', payment_sent_at: at, receipt_at: at })).toBe('checking');
    expect(proPaymentStep({ status: 'approved', payment_sent_at: at, receipt_at: at })).toBe('done');
    expect(proPaymentStep({ status: 'declined', payment_sent_at: at, receipt_at: at })).toBe('closed');
  });
});

describe('sending the card', () => {
  it('tells the creator and gives a link; sending again keeps the same link', async () => {
    const token = await send();
    expect(row()).toMatchObject({ status: 'contacted', amount_paise: 99900, pay_token: token });
    expect(notifyUser).toHaveBeenCalledWith(expect.objectContaining({ userId: 'asha', link: '/dashboard/billing' }));
    expect(await send()).toBe(token);
  });
  it('refuses while there is nowhere to pay', async () => {
    db.pro_payment_details = [];
    expect((await patch({ action: 'send_card', amount_paise: 99900 })).status).toBe(409);
    expect(notifyUser).not.toHaveBeenCalled();
  });
  it('refuses view-only staff', async () => {
    caller.id = 'viewer';
    db.profiles.push({ id: 'viewer', role: 'admin', is_super_admin: false });
    expect((await patch({ action: 'send_card', amount_paise: 99900 })).status).toBe(403);
    expect(row().pay_token).toBeNull();
  });
});

describe('the payment page', () => {
  it('shows what to pay, a QR code and only a first name', async () => {
    const token = await send();
    const { body } = await call(pay.GET, `/api/pay/${token}`, undefined, token);
    expect(body).toMatchObject({ step: 'pay', name: 'Asha', amount_paise: 99900, upi: { id: 'influnet@okbank' } });
    expect(body.upi.qr).toMatch(/^data:image\/png;base64,/);
    expect(JSON.stringify(body)).not.toMatch(/Rao|a@test|9000000000/);
  });
  it('answers 404 to a wrong link', async () => {
    const wrong = newPayToken();
    expect((await call(pay.GET, `/api/pay/${wrong}`, undefined, wrong)).status).toBe(404);
  });
  it('takes a receipt, tells the team that can approve, and does not give Pro', async () => {
    const token = await send();
    const up = await call(receipt.POST, `/api/pay/${token}/receipt`, { content_type: 'image/png' }, token);
    expect(up.body.path).toMatch(new RegExp(`^${ID}/.+\\.png$`));
    notifyUser.mockClear();
    const sent = { method: 'upi', reference: 'UTR1', receipt_path: up.body.path };
    expect((await call(pay.POST, `/api/pay/${token}`, sent, token)).status).toBe(200);
    expect(row()).toMatchObject({ status: 'contacted', paid_reference: 'UTR1', receipt_path: up.body.path });
    expect(notifyUser.mock.calls.map(([n]) => n.userId).sort()).toEqual(['admin-1', 'boss']);
    expect(rpc).not.toHaveBeenCalled();

    // A second tap changes nothing and does not ring the team again.
    expect((await call(pay.POST, `/api/pay/${token}`, { ...sent, reference: 'UTR2' }, token)).status).toBe(200);
    expect(row().paid_reference).toBe('UTR1');
    expect(notifyUser).toHaveBeenCalledTimes(2);
  });
  it('refuses an empty answer and a file from another request', async () => {
    const token = await send();
    expect((await call(pay.POST, `/api/pay/${token}`, { method: 'upi' }, token)).status).toBe(400);
    for (const receipt_path of ['someone-else/x.png', `${ID}/../x.png`]) {
      expect((await call(pay.POST, `/api/pay/${token}`, { method: 'upi', receipt_path }, token)).status).toBe(400);
    }
    expect(row().receipt_at).toBeNull();
  });
});

describe('checking the receipt', () => {
  const paid = async () => {
    const token = await send();
    await call(pay.POST, `/api/pay/${token}`, { method: 'upi', reference: 'UTR1', receipt_path: `${ID}/a.png` }, token);
    return token;
  };
  it('shows the receipt to the team', async () => {
    await paid();
    const { body } = await call(requests.GET, '/api/admin/subscriptions/requests?status=open');
    expect(body.requests[0]).toMatchObject({ step: 'checking', receipt_url: `https://see.test/${ID}/a.png` });
  });
  it('hides the receipt from anyone who may not see money', async () => {
    await paid();
    db.admin_members[0].hidden_fields = ['money'];
    const { body } = await call(requests.GET, '/api/admin/subscriptions/requests?status=open');
    expect(body.requests[0].receipt_url).toBeNull();
  });
  it('can be sent back with a reason, and the creator can try again', async () => {
    const token = await paid();
    expect((await patch({ action: 'ask_again', note: '' })).status).toBe(400);
    expect((await patch({ action: 'ask_again', note: 'It is cut off' })).status).toBe(200);
    const { body } = await call(pay.GET, `/api/pay/${token}`, undefined, token);
    expect(body).toMatchObject({ step: 'pay', problem: 'It is cut off' });
  });
  it('cannot be overwritten by a new card, or withdrawn by the creator', async () => {
    await paid();
    expect((await patch({ action: 'send_card', amount_paise: 100 })).status).toBe(409);
    caller.id = 'asha';
    expect((await call(mine.DELETE, '/api/billing/requests', {}, undefined, 'DELETE')).status).toBe(409);
    expect(row().status).toBe('contacted');
  });
  it('gives Pro and records the payment in one step', async () => {
    await paid();
    rpc.mockResolvedValueOnce({ data: { user_id: 'asha', ends_at: '2027-01-28T00:00:00Z', payment_id: 'p1' }, error: null });
    expect((await patch({ action: 'approve', amount_paise: 99900, method: 'upi', reference: 'UTR1' })).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('approve_subscription_request', expect.objectContaining({ p_id: ID, p_actor: 'admin-1', p_amount_paise: 99900, p_reference: 'UTR1' }));
    expect(notifyUser).toHaveBeenLastCalledWith(expect.objectContaining({ userId: 'asha', title: 'You are on Influnet Pro' }));
  });
  it('says so when the payment ID was used before, and tells nobody they have Pro', async () => {
    await paid();
    notifyUser.mockClear();
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'reference_used' } });
    const r = await patch({ action: 'approve', amount_paise: 99900, method: 'upi', reference: 'UTR1' });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/already recorded/);
    expect(notifyUser).not.toHaveBeenCalled();
  });
});

describe('where the money goes', () => {
  const put = (body: Row) => call(details.PUT, '/api/admin/subscriptions/payment-details', body, undefined, 'PUT');
  const next = { upi_id: 'other@upi', payee_name: 'Other', bank_details: '' };
  it('is changed by a super admin only', async () => {
    expect((await put(next)).status).toBe(403);
    expect(db.pro_payment_details[0].upi_id).toBe('influnet@okbank');
    caller.id = 'boss';
    expect((await put(next)).status).toBe(200);
    expect(db.pro_payment_details[0].upi_id).toBe('other@upi');
    expect(db.admin_audit_log.at(-1)).toMatchObject({ action: 'pro_payment_details_updated' });
  });
  it('refuses a mistyped UPI ID', async () => {
    caller.id = 'boss';
    expect((await put({ ...next, upi_id: 'other@gmail.com' })).status).toBe(400);
  });
});
