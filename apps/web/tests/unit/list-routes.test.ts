/**
 * GET /api/conversations and GET /api/collabs, the two slowest screens until
 * 2026-12-26. They now read everything in one parallel round, a page at a time,
 * and must not lose what the page leaves out: pinned chats, a linked chat, and
 * requests still waiting for an answer. Chat previews must never cost a wait on
 * Stream.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { withAuth, afterQueue, queryChannels } = vi.hoisted(() => ({
  withAuth: vi.fn(), afterQueue: [] as Array<() => unknown>, queryChannels: vi.fn(),
}));
vi.mock('@/lib/api', async (original) => ({ ...(await original<object>()), withAuth }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => null) }));
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: (f: () => unknown) => { afterQueue.push(f); } }));
vi.mock('@/lib/feature-flags', () => ({ vendorEnabled: () => true }));
vi.mock('@/lib/stream', () => ({ getStreamClient: () => ({ queryChannels }) }));
const saved: any[] = [];
vi.mock('@/lib/supabase/service', () => ({ serviceRoleClient: () => fakeDb((op) => { saved.push(op); return []; }) }));

import { GET as getConversations } from '@/app/api/conversations/route';
import { GET as getCollabs } from '@/app/api/collabs/route';
import { listLimit } from '@/lib/paginate';

type Op = { table: string; values?: any; filters: any[]; limit?: number };
/** Every awaited chain is answered by `respond`. */
function fakeDb(respond: (op: Op) => unknown[]): any {
  return {
    from(table: string) {
      const op: Op = { table, filters: [] };
      const b: any = {
        select: () => b, order: () => b, neq: () => b, or: () => b,
        update: (v: any) => { op.values = v; return b; },
        eq: (c: string, v: any) => { op.filters.push([c, v]); return b; },
        in: (c: string, v: any) => { op.filters.push([c, v]); return b; },
        lte: (c: string, v: any) => { op.filters.push([c, v]); return b; },
        limit: (n: number) => { op.limit = n; return b; },
        then: (ok: any, no: any) => Promise.resolve().then(() => ({ data: respond(op), error: null })).then(ok, no),
      };
      return b;
    },
  };
}
const signIn = (respond: (op: Op) => unknown[]) =>
  withAuth.mockResolvedValue({ ok: true, user: { id: 'me' }, supabase: fakeDb(respond) });
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const chat = (n: number, over = {}) => ({
  id: id(n), created_at: '2026-12-01T00:00:00Z', last_message_at: `2026-12-${String(28 - n).padStart(2, '0')}T00:00:00Z`,
  last_message_preview: `hello ${n}`, last_message_sender_id: 'them', participants: [], mine: [{ user_id: 'me' }], ...over,
});

beforeEach(() => {
  vi.clearAllMocks(); afterQueue.length = 0; saved.length = 0;
  process.env.STREAM_API_KEY = 'k'; process.env.STREAM_API_SECRET = 's';
});

describe('listLimit', () => {
  it('defaults, clamps and ignores nonsense', () => {
    expect([null, '30', '9999', '0', '-4', 'abc', '2.9'].map((v) => listLimit(v))).toEqual([200, 30, 500, 200, 200, 200, 2]);
  });
});

describe('GET /api/conversations', () => {
  it('returns a page, plus the pinned and the linked chat beyond it', async () => {
    signIn((op) => {
      if (op.table === 'conversation_pins') return [{ conversation_id: id(1) }, { conversation_id: id(8) }];
      if (op.table === 'conversations') {
        const extra = op.filters.find(([c]) => c === 'id');
        return extra ? extra[1].map((x: string) => chat(Number(x.slice(-2)))) : [chat(1), chat(2), chat(3)];
      }
      return [];
    });
    const body = await (await getConversations(new Request(`http://t/api/conversations?limit=2&include=${id(9)}`))).json();
    expect(body.has_more).toBe(true);
    expect(body.conversations.map((c: any) => [c.id, c.pinned])).toEqual([[id(1), true], [id(2), false], [id(8), true], [id(9), false]]);
  });

  it('keeps the shape installed apps read, and only ever reads your own chats', async () => {
    const ops: Op[] = [];
    signIn((op) => {
      ops.push(op);
      if (op.table === 'conversations') return [chat(1), chat(2, { last_message_sender_id: null, last_message_preview: null })];
      if (op.table === 'campaign_projects') return [{
        id: 7, title: 'P', status: 'active', conversation_id: null, created_at: 'x', owner_user_id: 'b', counterparty_user_id: 'me',
        owner: { id: 'b', name: 'Bo', role: 'business_owner', business: { company_name: 'Bo Ltd' }, creator: null }, counterparty: { id: 'me' },
      }];
      if (op.table === 'project_proposals') return [{ conversation_id: id(1), proposed_by: 'b', budget: 500 }, { conversation_id: null, proposed_by: 'me', budget: 1 }];
      return [];
    });
    const body = await (await getConversations(new Request('http://t/api/conversations'))).json();
    expect(body.proposals).toEqual([{ conversation_id: id(1), from_me: false, budget: 500 }]);
    expect(body.conversations[0]).toEqual({
      id: id(1), created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-27T00:00:00Z', participants: [], pinned: false,
      messages: [{ id: `last:${id(1)}`, body: 'hello 1', created_at: '2026-12-27T00:00:00Z', sender_user_id: 'them' }],
    });
    expect(body.conversations[1].messages).toEqual([]);
    expect(body.has_more).toBe(false);
    expect(body.projects).toEqual([{
      type: 'project', project_id: 7, title: 'P', status: 'active', conversation_id: null, created_at: 'x',
      partner: { id: 'b', name: 'Bo', role: 'business_owner', company_name: 'Bo Ltd' },
    }]);
    expect(ops.find((o) => o.table === 'conversations')!.filters).toContainEqual(['mine.user_id', 'me']);
  });

  it('asks Stream only after the reply, once per person, and repairs what it missed', async () => {
    withAuth.mockResolvedValue({ ok: true, user: { id: 'repair-me' }, supabase: fakeDb((op) => (op.table === 'conversations' ? [chat(1), chat(2)] : [])) });
    queryChannels.mockResolvedValue([
      { id: `conv_${id(1)}`, state: { messages: [{ user: { id: 'them' }, text: '', created_at: '2026-12-28T10:00:00Z' }] } },
      { id: `conv_${id(2)}`, state: { messages: [{ user: { id: 'them' }, text: 'old', created_at: '2026-12-01T10:00:00Z' }] } },
    ]);
    await getConversations(new Request('http://t/api/conversations'));
    expect(queryChannels).not.toHaveBeenCalled();
    for (const f of afterQueue.splice(0)) await f();
    expect(saved).toHaveLength(1);
    expect(saved[0].values).toEqual({ last_message_at: '2026-12-28T10:00:00.000Z', last_message_preview: 'Sent an attachment', last_message_sender_id: 'them' });
    await getConversations(new Request('http://t/api/conversations'));
    for (const f of afterQueue.splice(0)) await f();
    expect(queryChannels).toHaveBeenCalledTimes(1);
  });
});

describe('GET /api/collabs', () => {
  const request = (n: number, over = {}) => ({
    id: `r${n}`, from_user_id: 'b', to_user_id: 'me', status: 'declined', created_at: `2026-12-0${9 - n}`,
    sender: { name: 'Bo', role: 'business_owner', business: { approval_status: 'approved' } }, receiver: { name: 'Me', role: 'influencer' }, ...over,
  });

  it('adds unanswered requests older than the page, once each', async () => {
    signIn((op) => {
      if (op.table !== 'collab_requests') return [];
      return op.filters.some(([c]) => c === 'status')
        ? [request(2, { status: 'pending' }), request(7, { status: 'on_hold' })]
        : [request(1), request(2, { status: 'pending' }), request(3)];
    });
    const body = await (await getCollabs(new Request('http://t/api/collabs?limit=2'))).json();
    expect(body.has_more).toBe(true);
    expect(body.collabs.map((c: any) => c.id)).toEqual(['r1', 'r2', 'r7']);
  });

  it('says "unknown", never nothing, when a sender\'s approval cannot be read', async () => {
    signIn((op) => (op.table === 'collab_requests' ? [request(1), request(2, { sender: { name: 'X', role: 'business_owner', business: null } })] : []));
    const body = await (await getCollabs(new Request('http://t/api/collabs'))).json();
    expect(body.collabs.map((c: any) => c.sender_business_approval_status)).toEqual(['approved', 'unknown']);
    expect(body.collabs[0].sender).toEqual({ name: 'Bo', role: 'business_owner' });
  });
});
