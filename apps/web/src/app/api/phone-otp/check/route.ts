import { NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { phoneOtpEnabled, validatePhoneVerification } from '@/lib/phone-otp';

/**
 * POST /api/phone-otp/check { phone, token } → { valid }
 *
 * Asked right before the login is created. A phone confirmation lasts 30
 * minutes; finding out afterwards leaves a login with no profile and an email
 * that counts as taken. register still decides for real.
 */
export async function POST(req: Request) {
  if (!phoneOtpEnabled()) return NextResponse.json({ valid: true });

  const limited = await enforceRateLimit(req, {
    bucket: 'phone-otp:check', limit: 180, windowMs: 10 * 60_000,
  });
  if (limited) return limited;

  const body = await req.json().catch(() => ({}));
  const token = typeof body?.token === 'string' ? body.token : '';
  // Not a token at all: the database would refuse the type, not the token.
  if (!/^[0-9a-f-]{36}$/i.test(token)) return NextResponse.json({ valid: false });

  const check = await validatePhoneVerification(token, typeof body.phone === 'string' ? body.phone : null);
  if (!check.ok && check.unknown) {
    return NextResponse.json({ error: check.error }, { status: 503 });
  }
  return NextResponse.json({ valid: check.ok });
}
