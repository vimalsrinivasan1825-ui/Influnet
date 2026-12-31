/**
 * The summary by email, beside the Teams card. The addresses are a server
 * setting (SERVICE_SUMMARY_EMAILS, comma-separated): they are nobody's account
 * and belong in no file of this public repository.
 */
import { createHash } from 'node:crypto';
import { isValidEmail } from '@/lib/email/client';
import { recordSent, renderAndSend } from '@/lib/email/policy';
import { getTemplate } from '@/lib/email/templates';
import { logger } from '@/lib/logger';
import { summarise } from './card';
import type { Row } from './readers';

const MOST = 10;

export function summaryRecipients(raw = process.env.SERVICE_SUMMARY_EMAILS): string[] {
  const all = (raw ?? '').split(',').map((a) => a.trim().toLowerCase()).filter(isValidEmail);
  return [...new Set(all)].slice(0, MOST);
}

/**
 * One mail to each address. `sent` is how many left; `reason` says why the rest
 * did not, in a word that carries no address. Never throws: the Teams card must
 * not depend on this.
 */
export async function emailSummary(
  rows: Row[],
  now: Date,
  to: string[],
  opts: { sample?: boolean; title?: string } = {},
): Promise<{ sent: number; reason: string | null }> {
  let sent = 0;
  let reason: string | null = null;
  const template = getTemplate('service_summary');
  if (!template) return { sent, reason: 'no_template' };
  const data = { ...summarise(rows, now, opts.title), sample: Boolean(opts.sample) };
  const day = now.toISOString().slice(0, 10);
  for (const address of to) {
    try {
      // A retry the same day is not delivered twice.
      const who = createHash('sha256').update(address).digest('hex').slice(0, 16);
      const result = await renderAndSend(template, data, address, {
        idempotencyKey: `service-summary:${opts.sample ? 'sample:' : ''}${day}:${who}`,
      });
      if (!result.sent) {
        reason = result.reason;
        continue;
      }
      sent += 1;
      // Recorded like any other mail, so it counts against the daily allowance.
      await recordSent({ userId: null, to: address, template: template.id, category: 'account', resendId: result.id });
    } catch (err) {
      reason = 'error';
      logger.warn('[services] the summary email did not go', { kind: err instanceof Error ? err.name : 'unknown' });
    }
  }
  return { sent, reason };
}
