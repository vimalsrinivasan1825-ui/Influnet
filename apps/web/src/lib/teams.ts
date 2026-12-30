/**
 * Post a card to one of the team's Microsoft Teams channels, through the
 * channel's Workflows webhook. The address is a secret (anyone who has it can
 * post), so it comes from the environment and is never written to a log.
 */
import { logger } from './logger';

export type TeamsChannel = 'alerts' | 'daily';

const URL_VAR: Record<TeamsChannel, string> = {
  alerts: 'TEAMS_ALERTS_WEBHOOK_URL',
  daily: 'TEAMS_DAILY_WEBHOOK_URL',
};
const TIMEOUT_MS = 10_000;

/** Whether there is anywhere to post. */
export function teamsChannelSet(channel: TeamsChannel): boolean {
  return Boolean(process.env[URL_VAR[channel]]);
}

/**
 * `card` is the body of an Adaptive Card. True only when Teams accepted it;
 * false when the channel is not set up or the post failed. Never throws.
 */
export async function postTeamsCard(channel: TeamsChannel, card: object): Promise<boolean> {
  const url = process.env[URL_VAR[channel]];
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'message',
        attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: card }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) logger.warn('[teams] the card was refused', { channel, status: res.status });
    return res.ok;
  } catch (err) {
    // The error's message can carry the address, so only its kind is written.
    logger.warn('[teams] the card could not be sent', { channel, reason: err instanceof Error ? err.name : 'unknown' });
    return false;
  }
}
