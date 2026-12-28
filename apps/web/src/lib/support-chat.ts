/**
 * The support chat: one conversation with the team, whatever number of tickets
 * is underneath. The console still works ticket by ticket; the person never
 * has to know. Uses the caller's own client, so RLS (migration 098) decides
 * what they can see, and `internal` notes never leave the console.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { notifyUser } from '@/lib/notify';
import { hourBucket } from '@/lib/email/policy';
import { tellTeam } from '@/lib/tell-team';

export const SUPPORT_CATEGORIES = ['account', 'payment', 'verification', 'project', 'bug', 'other'] as const;
export const SUPPORT_LINK = '/dashboard/support';
/** How far back the chat goes. */
const KEPT = 200;
/** A solved question answered within this time is the same one; later is a new one. */
const REOPEN_MS = 3 * 24 * 60 * 60 * 1000;

export interface SupportMessage { id: string; body: string; from_admin: boolean; created_at: string }
interface TicketRow { id: string; status: string; user_read_at: string; last_message_at: string; awaiting_admin: boolean }

const clip = (text: string, max: number) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

async function ticketsOf(sb: SupabaseClient, userId: string): Promise<TicketRow[]> {
  const { data, error } = await sb
    .from('support_tickets')
    .select('id, status, user_read_at, last_message_at, awaiting_admin')
    .eq('user_id', userId)
    .order('last_message_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as TicketRow[];
}

export async function readSupportChat(sb: SupabaseClient, userId: string, opts: { markRead: boolean }) {
  const tickets = await ticketsOf(sb, userId);
  if (!tickets.length) return { messages: [] as SupportMessage[], unread: 0, solved: false };

  const { data, error } = await sb
    .from('ticket_messages')
    .select('id, body, from_admin, created_at, ticket_id')
    .in('ticket_id', tickets.map((t) => t.id))
    .eq('internal', false)
    .order('created_at', { ascending: false })
    .limit(KEPT);
  if (error) throw error;

  const rows = data ?? [];
  const readAt = new Map(tickets.map((t) => [t.id, Date.parse(t.user_read_at)]));
  const fresh = rows.filter((m) => m.from_admin && Date.parse(m.created_at) > readAt.get(m.ticket_id)!);

  if (opts.markRead && fresh.length) {
    // The time of the newest reply shown, not "now": one that lands in between stays new.
    const { error: readError } = await sb
      .from('support_tickets')
      .update({ user_read_at: fresh[0]!.created_at })
      .in('id', [...new Set(fresh.map((m) => m.ticket_id as string))])
      .eq('user_id', userId);
    if (readError) throw readError;
  }

  return {
    messages: rows.reverse().map(({ id, body, from_admin, created_at }) => ({ id, body, from_admin, created_at }) as SupportMessage),
    unread: opts.markRead ? 0 : fresh.length,
    solved: ['resolved', 'closed'].includes(tickets[0]!.status),
  };
}

/** Adds to the open question, or starts one. */
export async function writeSupportMessage(
  sb: SupabaseClient,
  user: { id: string; name: string | null },
  input: { message: string; category: string; context: Record<string, string> },
): Promise<SupportMessage> {
  const current = (await ticketsOf(sb, user.id)).find(
    (t) => t.status === 'open' || t.status === 'pending' ||
      (t.status === 'resolved' && Date.now() - Date.parse(t.last_message_at) < REOPEN_MS),
  );
  let ticketId = current?.id;
  if (!ticketId) {
    const { data, error } = await sb
      .from('support_tickets')
      .insert({ user_id: user.id, subject: clip(input.message, 80), category: input.category, context: input.context })
      .select('id')
      .single();
    if (error) throw error;
    ticketId = data.id as string;
  }

  const { data, error } = await sb
    .from('ticket_messages')
    .insert({ ticket_id: ticketId, author_id: user.id, from_admin: false, body: input.message })
    .select('id, body, from_admin, created_at')
    .single();
  if (error) throw error;

  // Once per turn, not once per line: the team is already on it after the first.
  if (!current?.awaiting_admin) await tellSupportTeam(ticketId, user.name, input.message);
  return data as SupportMessage;
}

export const tellSupportTeam = (ticketId: string, name: string | null, message: string) =>
  tellTeam('support', `${name || 'Someone'} wrote to support`, clip(message, 140), { type: 'support', query: `?id=${ticketId}` });

/** The team answered: bell and phone at once, and at most one email an hour. */
export const tellSupportReply = (userId: string, ticketId: string, message: string) =>
  notifyUser({
    userId, type: 'support', title: 'Influnet Support replied', body: clip(message, 140), link: SUPPORT_LINK,
    email: { dedupeKey: `support:${ticketId}:${hourBucket()}` },
  });
