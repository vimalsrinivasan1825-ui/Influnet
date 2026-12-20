import { NextResponse } from 'next/server';
import type { ZodObject, ZodRawShape } from 'zod';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';

/**
 * List / create / update / delete handlers for a table whose rows belong to
 * one user (migration 208: client_contacts, personal_projects,
 * shoot_reminders).
 *
 * The caller's own Supabase client does every read and write, so the table's
 * owner-only RLS policy is the real guard; `.eq('owner_user_id')` and the
 * forced owner on insert are belt and braces. Response shape is
 * `{ [plural]: rows }` for lists and `{ [singular]: row }` for the rest —
 * stated per route in docs/api/openapi.overrides.json.
 */
export function ownerCrud<S extends ZodRawShape>(opts: {
  table: string;
  singular: string;
  plural: string;
  schema: ZodObject<S>;
  orderBy: string;
  ascending?: boolean;
  /** Extra check on a parsed body before it is written; return a message to refuse. */
  validate?: (body: Record<string, any>, ctx: { supabase: any; userId: string }) => Promise<string | null>;
}) {
  const { table, singular, plural, schema } = opts;

  async function GET(req: Request) {
    try {
      const auth = await withAuth(req);
      if (!auth.ok) return auth.res;
      const { supabase, user } = auth;
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('owner_user_id', user.id)
        .order(opts.orderBy, { ascending: opts.ascending ?? false })
        .limit(500);
      if (error) return jsonError(500, `Could not load ${plural}`, error);
      return NextResponse.json({ [plural]: data ?? [] });
    } catch (error) {
      return jsonError(500, 'Internal server error', error);
    }
  }

  async function POST(req: Request) {
    try {
      const auth = await withAuth(req);
      if (!auth.ok) return auth.res;
      const { supabase, user } = auth;
      const limited = await enforceRateLimit(req, {
        bucket: `${table}:write`, limit: 60, windowMs: 60_000, key: user.id,
      });
      if (limited) return limited;

      const parsed = schema.safeParse(await req.json().catch(() => null));
      if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
      const problem = await opts.validate?.(parsed.data, { supabase, userId: user.id });
      if (problem) return jsonError(400, problem);

      const { data, error } = await supabase
        .from(table)
        .insert({ ...parsed.data, owner_user_id: user.id })
        .select('*')
        .single();
      if (error) return jsonError(500, `Could not save ${singular}`, error);
      return NextResponse.json({ [singular]: data }, { status: 201 });
    } catch (error) {
      return jsonError(500, 'Internal server error', error);
    }
  }

  async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
    try {
      const auth = await withAuth(req);
      if (!auth.ok) return auth.res;
      const { supabase, user } = auth;
      const { id } = await ctx.params;

      const parsed = schema.partial().safeParse(await req.json().catch(() => null));
      if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
      if (Object.keys(parsed.data).length === 0) return jsonError(400, 'Nothing to update');
      const problem = await opts.validate?.(parsed.data, { supabase, userId: user.id });
      if (problem) return jsonError(400, problem);

      const { data, error } = await supabase
        .from(table)
        .update(parsed.data)
        .eq('id', id)
        .eq('owner_user_id', user.id)
        .select('*')
        .maybeSingle();
      if (error) return jsonError(500, `Could not update ${singular}`, error);
      if (!data) return jsonError(404, 'Not found');
      return NextResponse.json({ [singular]: data });
    } catch (error) {
      return jsonError(500, 'Internal server error', error);
    }
  }

  async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
    try {
      const auth = await withAuth(req);
      if (!auth.ok) return auth.res;
      const { supabase, user } = auth;
      const { id } = await ctx.params;
      const { data, error } = await supabase
        .from(table)
        .delete()
        .eq('id', id)
        .eq('owner_user_id', user.id)
        .select('id');
      if (error) return jsonError(500, `Could not delete ${singular}`, error);
      if (!data || data.length === 0) return jsonError(404, 'Not found');
      return NextResponse.json({ ok: true });
    } catch (error) {
      return jsonError(500, 'Internal server error', error);
    }
  }

  return { GET, POST, PATCH, DELETE };
}
