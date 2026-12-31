/**
 * POST /api/admin/mac: open the developer login with this Mac's fingerprint (lib/owner-door.ts).
 *
 *   { step: 'start' }                    → { kind: 'register' | 'open', options }
 *   { step: 'start', replace: true }     → the same for a new Mac, from an open sign-in
 *   { step: 'finish', kind, response }   → { ok: true }
 *
 * The one owner route that answers before the door is open, so it checks for itself who
 * is asking. Registering needs the authenticator code; replacing needs the present Mac.
 */
import { z } from 'zod';
import { adminJson, adminNoRoute, jsonError, sessionIdOf, withOwnerAtTheDoor } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { deviceName } from '@/lib/device-name';
import { DoorError, openOptions, openWith, register, registerOptions } from '@/lib/owner-door';
import { enforceRateLimit } from '@/lib/rate-limit';

const Body = z.discriminatedUnion('step', [
  z.strictObject({ step: z.literal('start'), replace: z.boolean().optional() }),
  z.strictObject({
    step: z.literal('finish'), kind: z.enum(['register', 'open']), replace: z.boolean().optional(),
    response: z.looseObject({ id: z.string().max(2000) }),
  }),
]);

export async function POST(req: Request) {
  try {
    const auth = await withOwnerAtTheDoor(req);
    if (!auth.ok) return auth.res;
    const { supabase: sb, user, door, secondFactor } = auth;
    const session = sessionIdOf(req);
    if (!session) return jsonError(401, 'Sign in again.');
    const limited = await enforceRateLimit(req, { bucket: 'admin:mac', key: user.id, limit: 20, windowMs: 60_000 });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Unknown step');
    const body = parsed.data;

    const kind = body.step === 'finish' ? body.kind : !door.mac || body.replace ? 'register' : 'open';
    if (kind === 'register') {
      if (door.mac && !(body.replace && door.open)) return jsonError(403, 'A Mac is already registered for this login.');
      if (!door.mac && !secondFactor) return jsonError(403, 'Enter the code from your authenticator app first.');
    }

    if (body.step === 'start') {
      const options = kind === 'register'
        ? await registerOptions(sb, user, session, req.headers)
        : await openOptions(sb, user.id, session, req.headers);
      return adminJson(req, { kind, options }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const audit = (action: 'developer_mac_registered' | 'developer_opened') =>
      auditAdmin({ actorId: user.id, actorEmail: user.email, action, targetType: 'admin_session', req });
    if (kind === 'register') {
      await register(sb, user.id, session, req.headers, body.response as never, deviceName(req.headers.get('user-agent') ?? '').slice(0, 80) || 'Mac', door.mac);
      await audit('developer_mac_registered');
    } else {
      await openWith(sb, user.id, session, req.headers, body.response as never);
      await audit('developer_opened');
    }
    return adminJson(req, { ok: true });
  } catch (error) {
    if (error instanceof DoorError) return jsonError(400, error.message);
    return jsonError(500, 'Could not check the fingerprint. Please try again.', error);
  }
}

// Every other method answers as at an address that does not exist (lib/admin-owner.ts).
export { adminNoRoute as GET, adminNoRoute as PUT, adminNoRoute as PATCH, adminNoRoute as DELETE };
