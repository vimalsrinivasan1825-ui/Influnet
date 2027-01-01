/**
 * The support chat: one conversation with the team, whatever number of tickets
 * is underneath. The console still works ticket by ticket; the person never
 * has to know. Uses the caller's own client, so RLS (migration 098) decides
 * what they can see, and `internal` notes never leave the console.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { planSupportReply, supportAnswerText, type SupportPlan, type SupportWait } from '@influnet/core';
import { notifyUser } from '@/lib/notify';
import { hourBucket } from '@/lib/email/policy';
import { captureException } from '@/lib/observability';
import { tellTeam } from '@/lib/tell-team';
import { recordOnly } from '@/lib/reminders';

export const SUPPORT_CATEGORIES = ['account', 'payment', 'verification', 'project', 'bug', 'other'] as const;
export const SUPPORT_LINK = '/dashboard/support';
/** How far back the chat goes. */
const KEPT = 200;
/** A solved question answered within this time is the same one; later is a new one. */
const REOPEN_MS = 3 * 24 * 60 * 60 * 1000;

export interface SupportMessage { id: string; body: string; from_admin: boolean; created_at: string; auto_key?: string | null }
interface TicketRow { id: string; status: string; user_read_at: string; last_message_at: string; awaiting_admin: boolean; auto_state?: 'answered' | 'helped' | 'person' | null }

const clip = (text: string, max: number) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

async function ticketsOf(sb: SupabaseClient, userId: string): Promise<TicketRow[]> {
  const { data, error } = await sb
    .from('support_tickets')
    .select('id, status, user_read_at, last_message_at, awaiting_admin, auto_state')
    .eq('user_id', userId)
    .order('last_message_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as TicketRow[];
}

export async function readSupportChat(sb: SupabaseClient, userId: string, opts: { markRead: boolean }) {
  const tickets = await ticketsOf(sb, userId);
  if (!tickets.length) return { messages: [] as SupportMessage[], unread: 0, solved: false, wait: null as SupportWait };

  const { data, error } = await sb
    .from('ticket_messages')
    .select('id, body, from_admin, created_at, ticket_id, auto_key')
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
    messages: rows.reverse().map(({ id, body, from_admin, created_at, auto_key }) => ({ id, body, from_admin, created_at, ...(auto_key ? { auto_key } : {}) }) as SupportMessage),
    unread: opts.markRead ? 0 : fresh.length,
    // An automatic answer closes the question by itself, so nothing waits for nobody.
    // To the person it is only solved once they say so.
    solved: ['resolved', 'closed'].includes(tickets[0]!.status) && tickets[0]!.auto_state !== 'answered',
    wait: (tickets[0]!.awaiting_admin ? 'person' : null) as SupportWait,
  };
}

const currentOf = (tickets: TicketRow[]) =>
  tickets.find(
    (t) => t.status === 'open' || t.status === 'pending' ||
      (t.status === 'resolved' && Date.now() - Date.parse(t.last_message_at) < REOPEN_MS),
  );

/**
 * Adds to the open question, or starts one. With `auto` (the service client; only the
 * server may write as the team) a simple question gets its answer at once and the
 * team is not disturbed. Anything else, any doubt and any error goes to a person.
 */
export async function writeSupportMessage(
  sb: SupabaseClient,
  user: { id: string; name: string | null; role?: string | null },
  input: { message: string; category: string; context: Record<string, string> },
  auto: SupabaseClient | null = null,
): Promise<{ message: SupportMessage; reply: SupportMessage | null }> {
  const current = currentOf(await ticketsOf(sb, user.id));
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

  // A person is already on it: an automatic answer would only get in the way.
  if (current?.awaiting_admin) return { message: data as SupportMessage, reply: null };
  const reply = auto ? await answerByItself(sb, auto, ticketId, user, input, !!current).catch((e) => {
    captureException(e, { tags: { feature: 'support', step: 'auto_answer' } });
    return null;
  }) : null;
  // Once per turn, not once per line: the team is already on it after the first.
  if (!reply) await tellSupportTeam(ticketId, user.name, input.message);
  return { message: data as SupportMessage, reply };
}

/**
 * The team, or Influnet by itself (`by` null), writes first: into the question that is
 * open, or a new one. `answers`: this is the answer to what they asked, so nobody has to
 * look at their question any more. False when it was not sent, because an automatic
 * message never goes between somebody's question and the team's answer.
 */
export async function writeAsTeam(
  admin: SupabaseClient, userId: string, input: { message: string; subject: string; by: string | null; answers?: boolean },
): Promise<boolean> {
  const current = currentOf(await ticketsOf(admin, userId));
  if (!input.by && current?.awaiting_admin) return false;
  // A conversation with a person stays one: no "That helped" buttons in it.
  const auto = !input.by && current?.auto_state !== 'person';
  let ticketId = current?.id;
  if (!ticketId) {
    const { data, error } = await admin.from('support_tickets')
      .insert({ user_id: userId, subject: input.subject, category: 'project', context: { from: 'first collab' } }).select('id').single();
    if (error) throw error;
    ticketId = data.id as string;
  }
  const { error } = await admin.from('ticket_messages')
    .insert({ ticket_id: ticketId, author_id: input.by, from_admin: true, body: input.message, ...(auto ? { auto_key: 'collab' } : {}) });
  if (error) throw error;
  if (auto) await setAuto(admin, ticketId, { auto_state: 'answered', status: 'resolved' });
  else if (input.by) {
    await setAuto(admin, ticketId, { auto_state: 'person', ...(current?.awaiting_admin && !input.answers ? { awaiting_admin: true, status: 'open' } : {}) });
  }
  if (!recordOnly()) await tellSupportReply(userId, ticketId, input.message);
  return true;
}

const THANKED = 'Happy to help. Write here any time.';

async function answerByItself(
  sb: SupabaseClient, auto: SupabaseClient, ticketId: string, user: { role?: string | null }, input: { message: string; category: string }, older: boolean,
): Promise<SupportMessage | null> {
  let given: string[] = [];
  let withPerson = false;
  let category = input.category;
  if (older) {
    const [said, ticket] = await Promise.all([
      sb.from('ticket_messages').select('auto_key, from_admin').eq('ticket_id', ticketId).eq('from_admin', true).eq('internal', false),
      sb.from('support_tickets').select('category').eq('id', ticketId).single(),
    ]);
    if (said.error) throw said.error;
    if (ticket.error) throw ticket.error;
    const rows = said.data ?? [];
    given = rows.flatMap((m) => (m.auto_key ? [m.auto_key as string] : []));
    withPerson = rows.some((m) => !m.auto_key);
    category = ticket.data.category as string;
  }
  const plan: SupportPlan = planSupportReply(input.message, { role: user.role ?? null, category, given, withPerson });
  if (plan.kind === 'person') {
    if (given.length) await setAuto(auto, ticketId, { auto_state: 'person' });
    return null;
  }
  const { data, error } = await auto
    .from('ticket_messages')
    .insert({ ticket_id: ticketId, author_id: null, from_admin: true, auto_key: plan.kind === 'thanks' ? 'thanks' : plan.question.key, body: plan.kind === 'thanks' ? THANKED : supportAnswerText(plan.question) })
    .select('id, body, from_admin, created_at, auto_key')
    .single();
  if (error) throw error;
  // Closed at once: a new message opens it again (098), and the average time a person
  // needs is counted from `resolved_at`, so that stays empty.
  await setAuto(auto, ticketId, { auto_state: plan.kind === 'thanks' ? 'helped' : 'answered', status: 'resolved' });
  return data as SupportMessage;
}

async function setAuto(auto: SupabaseClient, ticketId: string, change: Record<string, unknown>) {
  const { error } = await auto.from('support_tickets').update(change).eq('id', ticketId);
  if (error) throw error;
}

/** The buttons under an automatic answer. Asking twice changes nothing and tells nobody twice. */
export async function answerSupportButton(sb: SupabaseClient, auto: SupabaseClient, user: { id: string; name: string | null }, action: 'helped' | 'person'): Promise<void> {
  const current = currentOf(await ticketsOf(sb, user.id));
  if (current?.auto_state !== 'answered') return;
  if (action === 'helped') return setAuto(auto, current.id, { auto_state: 'helped' });

  const { data, error } = await auto
    .from('support_tickets')
    .update({ auto_state: 'person', status: 'open', awaiting_admin: true, last_message_at: new Date().toISOString() })
    .eq('id', current.id).eq('auto_state', 'answered')
    .select('id');
  if (error) throw error;
  if (!data?.length) return;
  const { data: last } = await sb.from('ticket_messages').select('body').eq('ticket_id', current.id).eq('from_admin', false).order('created_at', { ascending: false }).limit(1);
  await tellSupportTeam(current.id, user.name, last?.[0]?.body ?? 'Asked to talk to a person');
}

export const tellSupportTeam = (ticketId: string, name: string | null, message: string) =>
  tellTeam('support', `${name || 'Someone'} wrote to support`, clip(message, 140), { type: 'support', query: `?id=${ticketId}` });

/** The team answered: bell and phone at once, and at most one email an hour. */
export const tellSupportReply = (userId: string, ticketId: string, message: string) =>
  notifyUser({
    userId, type: 'support', title: 'Influnet Support replied', body: clip(message, 140), link: SUPPORT_LINK,
    email: { dedupeKey: `support:${ticketId}:${hourBucket()}` },
  });
