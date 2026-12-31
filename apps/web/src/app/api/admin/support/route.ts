import { adminJson, callerClient, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { tellSupportReply } from '@/lib/support-chat';

/**
 * The admin support inbox.
 *
 * Uses the service-role client from `withAdmin` because the queue joins
 * `profiles` for the requester's name and email — columns that migration 048
 * hides from the `authenticated` role via column grants.
 */

const STATUSES = ['open', 'pending', 'resolved', 'closed'] as const;
const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase } = auth;

    const url = new URL(req.url);
    const status = url.searchParams.get('status');
    const ticketId = url.searchParams.get('id');

    // Single-thread view, including internal notes (admins only ever read this
    // route, and the service-role client bypasses the RLS filter that hides
    // them from users).
    if (ticketId) {
      const { data: ticket, error } = await supabase
        .from('support_tickets')
        .select(`
          id, subject, category, status, priority, context, created_at,
          resolved_at, awaiting_admin, last_message_at, auto_state,
          user:profiles!support_tickets_user_id_fkey(id, name, email, role)
        `)
        .eq('id', ticketId)
        .maybeSingle();

      if (error) return jsonError(500, 'Could not load the ticket', error);
      if (!ticket) return jsonError(404, 'Ticket not found');

      const { data: messages, error: messagesError } = await supabase
        .from('ticket_messages')
        .select('id, body, from_admin, internal, created_at, author_id, auto_key')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true });

      if (messagesError) return jsonError(500, 'Could not load the ticket', messagesError);
      return adminJson(req, { ticket, messages: messages ?? [] });
    }

    let query = supabase
      .from('support_tickets')
      .select(`
        id, subject, category, status, priority, created_at,
        last_message_at, awaiting_admin, auto_state,
        user:profiles!support_tickets_user_id_fkey(id, name, email, role)
      `)
      .limit(200);
    // Oldest waiting first: the queue's job is to surface who has been
    // ignored longest, not who wrote most recently.
    if (status !== 'auto') query = query.order('awaiting_admin', { ascending: false }).order('last_message_at', { ascending: true });

    if (status === 'auto') {
      query = query.in('auto_state', ['answered', 'helped']).order('last_message_at', { ascending: false });
    } else if (status && (STATUSES as readonly string[]).includes(status)) {
      // The ones nobody on the team touched have their own list.
      query = query.eq('status', status).or('auto_state.is.null,auto_state.eq.person');
    } else {
      query = query.in('status', ['open', 'pending']);
    }

    const { data, error } = await query;
    if (error) return jsonError(500, 'Could not load the support queue', error);

    // Counters come from the RPC so the numbers on the badge and the numbers
    // in the list can never disagree because of a different WHERE clause.
    // Through the admin's own client: the RPC refuses the service role.
    const caller = callerClient(req);
    const [{ data: stats }, { data: auto }] = await Promise.all([caller.rpc('get_admin_support_stats'), caller.rpc('admin_support_auto_stats')]);

    return adminJson(req, { tickets: data ?? [], stats: stats ?? null, auto: auto ?? null });
  } catch (error) {
    return jsonError(500, 'Could not load the support queue', error);
  }
}

/** Admin reply, including internal notes. */
export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const body = (await req.json().catch(() => ({}))) as {
      ticket_id?: unknown;
      message?: unknown;
      internal?: unknown;
    };

    const ticketId = typeof body.ticket_id === 'string' ? body.ticket_id : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const internal = body.internal === true;

    if (!ticketId) return jsonError(400, 'ticket_id is required');
    if (message.length < 1 || message.length > 5000) {
      return jsonError(400, 'Write a reply between 1 and 5000 characters');
    }

    const { data, error } = await supabase
      .from('ticket_messages')
      .insert({
        ticket_id: ticketId,
        author_id: user.id,
        from_admin: true,
        internal,
        body: message,
      })
      .select('id, body, from_admin, internal, created_at')
      .single();

    if (error) return jsonError(500, 'Could not send the reply', error);

    // An internal note is for the team: the person must never hear of it.
    if (!internal) {
      const { data: ticket } = await supabase.from('support_tickets').select('user_id').eq('id', ticketId).maybeSingle();
      // A person has written: from here on it is theirs, never answered automatically.
      await supabase.from('support_tickets').update({ auto_state: 'person' }).eq('id', ticketId).in('auto_state', ['answered', 'helped']);
      if (ticket) await tellSupportReply(ticket.user_id, ticketId, message);
    }

    await auditAdmin({
      actorId: user.id,
      actorEmail: user.email ?? null,
      action: internal ? 'support_note_added' : 'support_replied',
      targetId: ticketId,
      targetType: 'support_ticket',
      req,
    });

    return adminJson(req, { message: data }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not send the reply', error);
  }
}

/** Move a ticket through the workflow: status, priority, assignment. */
export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const body = (await req.json().catch(() => ({}))) as {
      id?: unknown;
      status?: unknown;
      priority?: unknown;
      assign_to_me?: unknown;
    };

    const id = typeof body.id === 'string' ? body.id : '';
    if (!id) return jsonError(400, 'id is required');

    const update: Record<string, unknown> = {};

    if (typeof body.status === 'string') {
      if (!(STATUSES as readonly string[]).includes(body.status)) {
        return jsonError(400, `status must be one of ${STATUSES.join(', ')}`);
      }
      update.status = body.status;
      // resolved_at drives the "average resolution time" stat. Set it when we
      // resolve and clear it if the ticket is reopened, so a ticket that
      // bounces twice does not report a negative or stale duration.
      update.resolved_at =
        body.status === 'resolved' || body.status === 'closed' ? new Date().toISOString() : null;
      if (body.status !== 'open') update.awaiting_admin = false;
    }

    if (typeof body.priority === 'string') {
      if (!(PRIORITIES as readonly string[]).includes(body.priority)) {
        return jsonError(400, `priority must be one of ${PRIORITIES.join(', ')}`);
      }
      update.priority = body.priority;
    }

    if (body.assign_to_me === true) update.assigned_to = user.id;
    if (body.assign_to_me === false) update.assigned_to = null;

    if (Object.keys(update).length === 0) {
      return jsonError(400, 'Nothing to update');
    }

    const { data, error } = await supabase
      .from('support_tickets')
      .update(update)
      .eq('id', id)
      .select('id, status, priority, assigned_to, resolved_at')
      .maybeSingle();

    if (error) return jsonError(500, 'Could not update the ticket', error);
    if (!data) return jsonError(404, 'Ticket not found');

    await auditAdmin({
      actorId: user.id,
      actorEmail: user.email ?? null,
      action: 'support_ticket_updated',
      targetId: id,
      targetType: 'support_ticket',
      metadata: update,
      req,
    });

    return adminJson(req, { ticket: data });
  } catch (error) {
    return jsonError(500, 'Could not update the ticket', error);
  }
}
