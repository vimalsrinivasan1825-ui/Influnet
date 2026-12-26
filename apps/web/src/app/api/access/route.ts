import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';

/**
 * The account owner's phones and browsers (migration 210).
 *
 * GET                              → { limits: { mobile, web, source, enforced, expires_at }, sessions: [...] }
 * PATCH  { session_id, label }     → name a device ("Priya's phone")
 * DELETE { session_id }            → sign that device out now
 *
 * Every RPC works on the caller's own account only; the session list and which
 * one is `is_current` come from the signed token.
 */
const PatchSchema = z.object({ session_id: z.string().uuid(), label: z.string().max(40) });
const DeleteSchema = z.object({ session_id: z.string().uuid() });

export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { data, error } = await auth.supabase.rpc('my_account_access');
    if (error) return jsonError(500, 'Could not load your devices', error);
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAuth(req, { fresh: true });
    if (!auth.ok) return auth.res;
    const limited = await enforceRateLimit(req, { bucket: 'access:write', limit: 20, windowMs: 60_000, key: auth.user.id });
    if (limited) return limited;
    const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'A device and a name of up to 40 characters are required');
    const { data, error } = await auth.supabase.rpc('rename_account_session', {
      p_session: parsed.data.session_id, p_label: parsed.data.label,
    });
    if (error) return jsonError(500, 'Could not rename that device', error);
    if (!data) return jsonError(404, 'That device is no longer signed in');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withAuth(req, { fresh: true });
    if (!auth.ok) return auth.res;
    const limited = await enforceRateLimit(req, { bucket: 'access:write', limit: 20, windowMs: 60_000, key: auth.user.id });
    if (limited) return limited;
    const parsed = DeleteSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'A device is required');
    const { data, error } = await auth.supabase.rpc('end_account_session', { p_session: parsed.data.session_id });
    if (error) return jsonError(500, 'Could not sign that device out', error);
    if (!data) return jsonError(404, 'That device is no longer signed in');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}
