import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PATCH as decideBusiness } from '@/app/api/admin/businesses/route';
import { PATCH as decideCreator } from '@/app/api/admin/verifications/route';
import { PATCH as decideCampaign } from '@/app/api/admin/campaigns/[id]/route';
import { PATCH as setReport } from '@/app/api/admin/reports/route';
import { PATCH as setFeedback } from '@/app/api/admin/feedback/route';
import { PATCH as setTicket, POST as replyTicket } from '@/app/api/admin/support/route';

/**
 * What Claude may ASK for. It never runs any of these: asking adds a pending row,
 * and a person approves it in the console (api/admin/mcp/actions/[id]). Only then
 * does run() call the console's own route, with that person's sign-in, so every
 * check, email and audit entry is the same as pressing the button there.
 *
 * Left out on purpose: money, deleting, broadcasts, team access, switches.
 *
 * describe() reads the database, so the person approves facts and not Claude's
 * account of them.
 */
export interface Described {
  title: string;
  facts: [label: string, value: string][];
  /** Why approving would fail right now. */
  blocked?: string;
}

interface McpAction<S extends z.ZodType = z.ZodType> {
  help: string;
  params: S;
  describe: (sb: SupabaseClient, p: z.infer<S>) => Promise<Described>;
  run: (req: Request, p: z.infer<S>) => Promise<Response>;
}
const action = <S extends z.ZodType>(a: McpAction<S>) => a as unknown as McpAction;

const id = z.uuid();
const note = z.string().trim().min(1).max(1000);
const gone = (what: string): Described => ({ title: `${what} not found`, facts: [], blocked: `This ${what.toLowerCase()} no longer exists.` });
const day = (v: unknown) => (v ? String(v).slice(0, 10) : 'Unknown');
const short = (v: unknown, n = 600) => { const s = String(v ?? '').trim(); return s.length > n ? `${s.slice(0, n)}…` : s || 'None'; };

/** The same person, calling the console's own route from inside the server. */
function as(req: Request, method: string, path: string, body: unknown): Request {
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const h of ['authorization', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'host', 'user-agent', 'x-influnet-client', 'x-request-id']) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Request(new URL(`/api/admin/${path}`, req.url), { method, headers, body: JSON.stringify(body) });
}

export const ACTIONS: Record<string, McpAction> = {
  decide_business: action({
    help: 'Approve or reject a business. It gets an email. Give a reason when rejecting: the business reads it.',
    params: z.strictObject({ user_id: id, decision: z.enum(['approved', 'rejected']), reason: note.optional() }),
    async describe(sb, p) {
      const { data } = await sb.from('business_profiles')
        .select('company_name, username, industry, website, city, approval_status, created_at').eq('user_id', p.user_id).maybeSingle();
      if (!data) return gone('Business');
      return {
        title: `${p.decision === 'approved' ? 'Approve' : 'Reject'} ${data.company_name ?? 'this business'}`,
        facts: [['Username', data.username ?? 'None'], ['Industry', data.industry ?? 'None'], ['Website', data.website ?? 'None'],
          ['City', data.city ?? 'None'], ['Joined', day(data.created_at)], ['Now', data.approval_status],
          ...(p.reason ? [['The business will read', p.reason] as [string, string]] : [])],
        blocked: data.approval_status === p.decision ? `This business is already ${p.decision}.` : undefined,
      };
    },
    run: (req, p) => decideBusiness(as(req, 'PATCH', 'businesses', { user_id: p.user_id, approval_status: p.decision, reason: p.reason })),
  }),

  decide_creator: action({
    help: 'Verify or reject a creator, or ask them for more information. They get a notification.',
    params: z.strictObject({ user_id: id, decision: z.enum(['verified', 'rejected', 'needs_more_info']), notes: note.optional() }),
    async describe(sb, p) {
      const [{ data: person }, { data: creator }, { data: claim }] = await Promise.all([
        sb.from('profiles').select('name, verification_status, created_at').eq('id', p.user_id).eq('role', 'influencer').maybeSingle(),
        sb.from('influencer_profiles').select('username, instagram_handle, instagram_followers, niche').eq('user_id', p.user_id).maybeSingle(),
        sb.from('social_account_claims').select('platform, handle').eq('user_id', p.user_id).eq('status', 'verified').limit(1).maybeSingle(),
      ]);
      if (!person) return gone('Creator');
      const verb = { verified: 'Verify', rejected: 'Reject', needs_more_info: 'Ask for more information from' }[p.decision];
      return {
        title: `${verb} ${person.name ?? 'this creator'}`,
        facts: [['Username', creator?.username ?? 'None'], ['Instagram', creator?.instagram_handle ?? 'None'],
          ['Followers', String(creator?.instagram_followers ?? 'Unknown')], ['Niche', short(creator?.niche)],
          ['Proven account', claim ? `${claim.platform}: ${claim.handle}` : 'None'], ['Joined', day(person.created_at)],
          ['Now', person.verification_status ?? 'None'], ...(p.notes ? [['Note', p.notes] as [string, string]] : [])],
        blocked: person.verification_status === p.decision ? 'This creator already has that status.'
          : p.decision === 'verified' && !claim ? 'This creator has not proven a social account yet, so they cannot be verified.' : undefined,
      };
    },
    run: (req, p) => decideCreator(as(req, 'PATCH', 'verifications', { user_id: p.user_id, status: p.decision, notes: p.notes })),
  }),

  decide_campaign: action({
    help: 'Approve a campaign waiting for review, so creators can see it, or send it back to draft.',
    params: z.strictObject({ campaign_id: id, decision: z.enum(['approve', 'reject']) }),
    async describe(sb, p) {
      const { data } = await sb.from('campaigns')
        .select('title, description, deliverables, status, created_at, business_user_id').eq('id', p.campaign_id).maybeSingle();
      if (!data) return gone('Campaign');
      const { data: biz } = await sb.from('business_profiles').select('company_name, approval_status').eq('user_id', data.business_user_id).maybeSingle();
      return {
        title: `${p.decision === 'approve' ? 'Publish' : 'Send back'} the campaign "${data.title}"`,
        facts: [['Business', `${biz?.company_name ?? 'Unknown'} (${biz?.approval_status ?? 'no status'})`], ['Description', short(data.description)],
          ['Deliverables', short(data.deliverables)], ['Created', day(data.created_at)], ['Now', data.status]],
        blocked: data.status !== 'pending_review' ? 'This campaign is not waiting for review.'
          : p.decision === 'approve' && biz?.approval_status !== 'approved' ? 'Approve the business first.' : undefined,
      };
    },
    run: (req, p) => decideCampaign(as(req, 'PATCH', `campaigns/${p.campaign_id}`, { action: p.decision }), { params: Promise.resolve({ id: p.campaign_id }) }),
  }),

  set_report_status: action({
    help: 'Move a report about a user forward: reviewing, actioned or dismissed. It does not block anyone.',
    params: z.strictObject({ report_id: id, status: z.enum(['reviewing', 'actioned', 'dismissed']) }),
    async describe(sb, p) {
      const { data } = await sb.from('user_reports').select('reason, details, status, created_at, reported:profiles!user_reports_reported_id_fkey(name)').eq('id', p.report_id).maybeSingle();
      if (!data) return gone('Report');
      const about = (data.reported as unknown as { name?: string } | null)?.name ?? 'an account';
      return {
        title: `Mark the report about ${about} as ${p.status}`,
        facts: [['Reason', data.reason], ['Details', short(data.details)], ['Sent', day(data.created_at)], ['Now', data.status]],
        blocked: data.status === p.status ? 'The report already has that status.' : undefined,
      };
    },
    run: (req, p) => setReport(as(req, 'PATCH', 'reports', { id: p.report_id, status: p.status })),
  }),

  set_feedback_status: action({
    help: 'Sort a piece of feedback: triaged, planned, shipped or declined, with an optional note for the team.',
    params: z.strictObject({ feedback_id: id, status: z.enum(['triaged', 'planned', 'shipped', 'declined']), note: note.optional() }),
    async describe(sb, p) {
      const { data } = await sb.from('product_feedback').select('kind, message, status, created_at').eq('id', p.feedback_id).maybeSingle();
      if (!data) return gone('Feedback');
      return {
        title: `Mark this feedback as ${p.status}`,
        facts: [['Feedback', short(data.message)], ['Kind', data.kind], ['Sent', day(data.created_at)], ['Now', data.status],
          ...(p.note ? [['Team note', p.note] as [string, string]] : [])],
      };
    },
    run: (req, p) => setFeedback(as(req, 'PATCH', 'feedback', { id: p.feedback_id, status: p.status, ...(p.note ? { admin_note: p.note } : {}) })),
  }),

  reply_support: action({
    help: 'Send a reply on a support ticket. The person gets exactly this text, so write it for them.',
    params: z.strictObject({ ticket_id: id, message: z.string().trim().min(1).max(5000) }),
    describe: (sb, p) => ticket(sb, p.ticket_id, (who) => `Reply to ${who}`, [['They will read', p.message]]),
    run: (req, p) => replyTicket(as(req, 'POST', 'support', { ticket_id: p.ticket_id, message: p.message })),
  }),

  set_support_status: action({
    help: 'Change a support ticket to open, pending, resolved or closed.',
    params: z.strictObject({ ticket_id: id, status: z.enum(['open', 'pending', 'resolved', 'closed']) }),
    describe: (sb, p) => ticket(sb, p.ticket_id, (who) => `Mark the ticket from ${who} as ${p.status}`, []),
    run: (req, p) => setTicket(as(req, 'PATCH', 'support', { id: p.ticket_id, status: p.status })),
  }),
};

async function ticket(sb: SupabaseClient, ticketId: string, title: (who: string) => string, extra: [string, string][]): Promise<Described> {
  const [{ data }, { data: last }] = await Promise.all([
    sb.from('support_tickets').select('subject, status, created_at, user:profiles!support_tickets_user_id_fkey(name)').eq('id', ticketId).maybeSingle(),
    sb.from('ticket_messages').select('body').eq('ticket_id', ticketId).eq('from_admin', false).order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!data) return gone('Ticket');
  const who = (data.user as unknown as { name?: string } | null)?.name ?? 'this person';
  return { title: title(who), facts: [['Subject', data.subject], ['Their last message', short(last?.body)], ['Opened', day(data.created_at)], ['Now', data.status], ...extra] };
}
