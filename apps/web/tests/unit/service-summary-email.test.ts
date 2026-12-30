import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  send: vi.fn(async (..._a: unknown[]) => ({ sent: true, id: 're_1' }) as { sent: boolean; id?: string; reason?: string }),
  record: vi.fn(),
}));
vi.mock('@/lib/email/policy', () => ({ renderAndSend: h.send, recordSent: h.record }));

import { emailSummary, summaryRecipients } from '@/lib/service-summary/email';
import type { Row } from '@/lib/service-summary/readers';
import { serviceSummaryEmail } from '@/lib/email/templates';
import { summarise } from '@/lib/service-summary/card';

const NOW = new Date('2027-01-11T03:30:00Z');
const rows: Row[] = [
  { key: 'a', name: 'First service', state: 'problem', left: '$0.00', advice: 'now', note: '<script>' },
  { key: 'b', name: 'Second service', state: 'working' },
];

describe('the summary by email', () => {
  beforeEach(() => vi.clearAllMocks());

  it('takes several addresses from the setting, and ignores what is not one', () => {
    expect(summaryRecipients(' One@example.test, two@example.test,, nonsense, one@example.test ')).toEqual(['one@example.test', 'two@example.test']);
    expect(summaryRecipients(undefined)).toEqual([]);
  });

  it('puts the overall line in the subject', () => {
    const data = (r: Row[]) => ({ ...summarise(r, NOW), sample: false });
    expect(serviceSummaryEmail.subject(data([rows[1]]) as never)).toBe('Influnet daily: all services working');
    expect(serviceSummaryEmail.subject(data(rows) as never)).toBe('Influnet daily: 1 needs attention');
    expect(serviceSummaryEmail.subject({ ...data(rows), sample: true } as never)).toBe('SAMPLE · Influnet daily: 1 needs attention');
  });

  it('says what the card says, in the same order, with text escaped', () => {
    const html = serviceSummaryEmail.render({ ...summarise(rows, NOW), sample: false } as never);
    const at = (s: string) => html.indexOf(s);
    expect(at('1 needs attention')).toBeLessThan(at('First service'));
    expect(at('First service')).toBeLessThan(at('Second service'));
    expect(at('Second service')).toBeLessThan(at('Expected cost this month'));
    expect(html).toContain('recharge now');
    expect(html).not.toContain('<script>');
  });

  it('sends to each address and records it in the daily count', async () => {
    const out = await emailSummary(rows, NOW, ['one@example.test', 'two@example.test']);
    expect(out).toEqual({ sent: 2, reason: null });
    expect(h.record).toHaveBeenCalledTimes(2);
    expect(h.record.mock.calls[0][0]).toMatchObject({ userId: null, template: 'service_summary' });
    const keys = h.send.mock.calls.map((c) => (c[3] as { idempotencyKey: string }).idempotencyKey);
    expect(new Set(keys).size).toBe(2);
    expect(keys.join()).not.toContain('example');
  });

  it('says why one did not go, and never throws', async () => {
    h.send.mockResolvedValueOnce({ sent: false, reason: 'disabled' }).mockRejectedValueOnce(new Error('down'));
    expect(await emailSummary(rows, NOW, ['one@example.test'])).toEqual({ sent: 0, reason: 'disabled' });
    expect(await emailSummary(rows, NOW, ['one@example.test'])).toEqual({ sent: 0, reason: 'error' });
    expect(h.record).not.toHaveBeenCalled();
  });
});
