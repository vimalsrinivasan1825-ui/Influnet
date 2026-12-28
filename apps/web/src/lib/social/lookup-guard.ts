// Shared guards for the signup lookups that need no login: how often one can be
// asked for, and what people are told when the provider is down.
//
// Every lookup is a billed provider call. The per-minute limits on each route
// stop a burst; these stop a slow drain, which is what emptied the monthly
// allowance on 2026-12-28 and stopped every creator signup for 11 hours.

import { NextResponse } from 'next/server';
import { checkRateLimit, clientKey } from '../rate-limit';
import { PLATFORM_LABEL, type SocialPlatform } from './types';

const HOUR = 60 * 60_000;

/** One account checked over and over. Real people peaked at 9 in two days. */
export const PER_HANDLE_HOURLY = 12;
/**
 * One network address across a day. Deliberately high: mobile carriers put many
 * people behind one address, so a low number here blocks genuine signups.
 */
export const PER_NETWORK_DAILY = 150;

/** What someone sees when we could not read the platform. Never blames them. */
export function lookupUnavailableMessage(platform: SocialPlatform): string {
  return `${PLATFORM_LABEL[platform]} checks are temporarily unavailable. This is on our side, not your account. Please try again in a few minutes.`;
}

/**
 * The answer when the provider failed. `manual` is what lets signup offer "add
 * it now, verify later": the screens show that choice only when the server says
 * so, never for a wrong or private handle, or someone who hit a limit.
 */
export function lookupUnavailableBody(platform: SocialPlatform) {
  const message = lookupUnavailableMessage(platform);
  return { status: 'error' as const, error: message, message, manual: platform === 'instagram' };
}

/**
 * Returns a 429 when this handle or this network has been looked up too often,
 * or null to go ahead. `scope` keeps "find my account" and "check my link" from
 * using up each other's attempts.
 *
 * The body carries `status: 'error'` because the signup screens read a verdict
 * from it, and `error` because the app's API client reads that one.
 */
export async function enforceLookupLimit(
  req: Request,
  opts: { scope: string; platform: SocialPlatform; handle: string },
): Promise<NextResponse | null> {
  const bucket = `lookup:${opts.scope}:${opts.platform}`;
  const handle = opts.handle.trim().replace(/^@/, '').toLowerCase();

  const perHandle = await checkRateLimit({
    bucket: `${bucket}:handle`,
    key: handle,
    limit: PER_HANDLE_HOURLY,
    windowMs: HOUR,
  });
  // Checked second so a refused handle does not also spend the network's share.
  const blocked = !perHandle.ok
    ? perHandle
    : await checkRateLimit({
        bucket: `${bucket}:network`,
        key: clientKey(req),
        limit: PER_NETWORK_DAILY,
        windowMs: 24 * HOUR,
      });
  if (blocked.ok) return null;

  const message = perHandle.ok
    ? 'Too many checks from this network today. Please try again later.'
    : 'This account has been checked many times. Please wait an hour and try again.';
  const retryAfter = Math.max(1, Math.ceil((blocked.resetAt - Date.now()) / 1000));
  return NextResponse.json(
    { status: 'error', error: message, message },
    { status: 429, headers: { 'Retry-After': String(retryAfter) } },
  );
}
