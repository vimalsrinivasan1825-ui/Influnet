import { beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.hoisted(() => vi.fn());
vi.mock('resend', () => ({ Resend: class { emails = { send }; } }));
vi.mock('@/lib/feature-flags', () => ({ flag: () => true, vendorEnabled: () => true }));
vi.mock('@/lib/observability', () => ({ captureException: vi.fn() }));

import { sendEmail } from '@/lib/email/client';
import { __resetBreakers, breakerStatus } from '@/lib/circuit-breaker';

const mail = { to: 'someone@example.com', subject: 'Hi', html: '<p>Hi</p>' };
const refuse = (name: string) => send.mockResolvedValue({ data: null, error: { name, message: name, statusCode: 429 } });
const sendFive = async () => {
  for (let i = 0; i < 5; i++) expect(await sendEmail(mail)).toMatchObject({ sent: false, reason: 'error' });
};

describe('when Resend refuses', () => {
  beforeEach(() => {
    __resetBreakers();
    send.mockReset();
    vi.stubEnv('RESEND_API_KEY', 'test');
    vi.stubEnv('EMAIL_ALLOWLIST', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('stops calling once the allowance is used up, so the outage is raised', async () => {
    refuse('daily_quota_exceeded');
    await sendFive();
    expect(breakerStatus().resend.state).toBe('open');
    await sendEmail(mail);
    expect(send).toHaveBeenCalledTimes(5);
  });

  it('keeps going when only this email was the problem', async () => {
    refuse('validation_error');
    await sendFive();
    refuse('rate_limit_exceeded');
    await sendFive();
    expect(breakerStatus().resend.state).toBe('closed');
  });
});
