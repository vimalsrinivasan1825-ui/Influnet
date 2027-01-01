import { NextResponse } from 'next/server';
import { jsonError, withAuth } from '@/lib/api';
import { CheckRefusal, startPin } from '@/lib/business-check';
import { enforceRateLimit } from '@/lib/rate-limit';

/**
 * For the installed app, which cannot ask the phone where it is: a page in the
 * phone's own browser that can save one pin. It works once, for 15 minutes.
 *
 * POST → { path }
 */
export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'business_owner') return jsonError(403, 'This is for business accounts.');
    const limited = await enforceRateLimit(req, { bucket: 'business:pin', limit: 10, windowMs: 600_000, key: auth.user.id });
    if (limited) return limited;
    return NextResponse.json({ path: await startPin(auth.user.id) });
  } catch (error) {
    if (error instanceof CheckRefusal) return jsonError(error.status, error.message);
    return jsonError(500, 'Could not open the map page. Please try again.', error);
  }
}
