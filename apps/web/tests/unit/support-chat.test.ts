import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The support chat over the tickets underneath it. What matters: one thread
 * whatever the number of tickets, nothing internal gets out, both sides are
 * told, and a turn tells the team once.
 */
const notifyUser = vi.fn(async (_: any) => true);
const tellTeam = vi.fn(async (..._: any[]) => {});
vi.mock('@/lib/notify', () => ({ notifyUser }));
vi.mock('@/lib/tell-team', () => ({ tellTeam }));
vi.mock('@/lib/email/policy', () => ({ hourBucket: () => 'h' }));
const { answerSupportButton, readSupportChat, writeSupportMessage, tellSupportReply } = await import('@/lib/support-chat');

type Row = Record<string, any>;
let db: Record<string, Row[]>;
let clock: number;
const now = () => new Date((clock += 1000)).toISOString();

function from(name: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null;
  let made: Row | null = null;
  let sort: [string, boolean] | null = null;
  const run = () => {
    if (made) return [made];
    let rows = db[name]!.filter((r) => filters.every((f) => f(r)));
    if (patch) rows.forEach((r) => Object.assign(r, patch));
    if (sort) { const [k, up] = sort; rows = [...rows].sort((a, b) => (a[k] < b[k] ? -1 : 1) * (up ? 1 : -1)); }
    return rows.map((r) => ({ ...r }));
  };
  const q: any = {
    select: () => q, limit: () => q,
    order: (k: string, o: { ascending: boolean }) => { sort = [k, o.ascending]; return q; },
    eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; },
    in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return q; },
    update: (p: Row) => { patch = p; return q; },
    insert: (p: Row) => {
      const at = now();
      made = { id: `${name}-${db[name]!.length + 1}`, created_at: at, ...(name === 'support_tickets' ? { status: 'open', awaiting_admin: true, user_read_at: at, last_message_at: at } : { internal: false }), ...p };
      db[name]!.push(made);
      if (name === 'ticket_messages') Object.assign(db.support_tickets!.find((t) => t.id === p.ticket_id)!, { awaiting_admin: !p.from_admin, last_message_at: at, ...(p.from_admin ? {} : { status: 'open' }) });
      return q;
    },
    single: async () => ({ data: run()[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) => ok({ data: run(), error: null }),
  };
  return q;
}
const sb = { from } as any;
const asha = { id: 'asha', name: 'Asha' };
const say = (message: string, category = 'other') => writeSupportMessage(sb, asha, { message, category, context: {} });
/** The same with automatic answers on. */
const ask = (message: string, category = 'other', role = 'influencer') => writeSupportMessage(sb, { ...asha, role }, { message, category, context: {} }, sb);
const reply = (body: string, internal = false) => from('ticket_messages').insert({ ticket_id: db.support_tickets!.at(-1)!.id, from_admin: true, internal, body });

beforeEach(() => {
  vi.clearAllMocks();
  clock = Date.now() - 60_000;
  db = { support_tickets: [], ticket_messages: [] };
});

describe('the support chat', () => {
  it('is empty before the first message', async () => {
    expect(await readSupportChat(sb, 'asha', { markRead: true })).toEqual({ messages: [], unread: 0, solved: false, wait: null });
  });

  it('opens one question, and tells the team once per turn', async () => {
    await say('I paid but Pro is not on', 'payment');
    await say('Here is the ID: 123');
    expect(db.support_tickets).toHaveLength(1);
    expect(db.support_tickets![0]).toMatchObject({ category: 'payment', subject: 'I paid but Pro is not on' });
    expect(tellTeam).toHaveBeenCalledTimes(1);
    reply('Looking now');
    await say('Thank you');
    expect(tellTeam).toHaveBeenCalledTimes(2);
    expect(tellTeam).toHaveBeenLastCalledWith('support', 'Asha wrote to support', 'Thank you', { type: 'support', query: '?id=support_tickets-1' });
  });

  it('counts replies until they are seen, and never shows a note', async () => {
    await say('Hello');
    reply('Hi Asha');
    reply('She is a VIP', true);
    const before = await readSupportChat(sb, 'asha', { markRead: false });
    expect(before.unread).toBe(1);
    expect(before.messages.map((m) => m.body)).toEqual(['Hello', 'Hi Asha']);
    await readSupportChat(sb, 'asha', { markRead: true });
    expect((await readSupportChat(sb, 'asha', { markRead: false })).unread).toBe(0);
    reply('Done');
    expect((await readSupportChat(sb, 'asha', { markRead: false })).unread).toBe(1);
  });

  it('goes back to a question solved just now, and starts a new one later, in the same thread', async () => {
    await say('First');
    const [t] = db.support_tickets!;
    Object.assign(t!, { status: 'resolved', awaiting_admin: false });
    expect((await readSupportChat(sb, 'asha', { markRead: false })).solved).toBe(true);
    await say('Not yet');
    expect(db.support_tickets).toHaveLength(1);
    Object.assign(t!, { status: 'resolved', last_message_at: '2020-01-01T00:00:00Z' });
    await say('Something else');
    expect(db.support_tickets).toHaveLength(2);
    expect((await readSupportChat(sb, 'asha', { markRead: false })).messages.map((m) => m.body)).toEqual(['First', 'Not yet', 'Something else']);
  });

  it('never reads or writes another person’s question', async () => {
    db.support_tickets!.push({ id: 'x', user_id: 'ravi', status: 'open', user_read_at: now(), last_message_at: now(), awaiting_admin: false });
    await say('Mine');
    expect(db.ticket_messages![0]!.ticket_id).not.toBe('x');
  });

  it('tells the person, with a link the installed app can open', async () => {
    await tellSupportReply('asha', 't1', 'Your Pro is on');
    expect(notifyUser).toHaveBeenCalledWith(expect.objectContaining({ userId: 'asha', type: 'support', link: '/dashboard/support', body: 'Your Pro is on', email: { dedupeKey: 'support:t1:h' } }));
  });
});

describe('automatic answers', () => {
  const chat = () => readSupportChat(sb, 'asha', { markRead: false });

  it('answers a simple question at once, and leaves the team alone', async () => {
    const { reply } = await ask('How do I add YouTube?');
    expect(reply).toMatchObject({ from_admin: true, auto_key: 'youtube' });
    expect(reply!.body).toMatch(/^1\. Open Social accounts/);
    expect(tellTeam).not.toHaveBeenCalled();
    expect(db.support_tickets![0]).toMatchObject({ auto_state: 'answered', status: 'resolved', awaiting_admin: false });
    // Solved is the person's word, not ours.
    expect(await chat()).toMatchObject({ solved: false, wait: null });
  });

  it('is solved when they say it helped, by button or by a thank you', async () => {
    await ask('How do I add YouTube?');
    await answerSupportButton(sb, sb, asha, 'helped');
    expect(await chat()).toMatchObject({ solved: true });
    db = { support_tickets: [], ticket_messages: [] };
    await ask('How do I add YouTube?');
    expect((await ask('ok thank you!')).reply!.auto_key).toBe('thanks');
    expect(db.support_tickets![0]!.auto_state).toBe('helped');
    expect(tellTeam).not.toHaveBeenCalled();
  });

  it('calls a person once when asked, with what the question was', async () => {
    await ask('How do I add YouTube?');
    await answerSupportButton(sb, sb, asha, 'person');
    await answerSupportButton(sb, sb, asha, 'person');
    expect(tellTeam).toHaveBeenCalledTimes(1);
    expect(tellTeam).toHaveBeenLastCalledWith('support', 'Asha wrote to support', 'How do I add YouTube?', expect.anything());
    expect(db.support_tickets![0]).toMatchObject({ auto_state: 'person', status: 'open', awaiting_admin: true });
    expect(await chat()).toMatchObject({ wait: 'person', solved: false });
  });

  it('goes to a person when they write again, and never answers over a person', async () => {
    await ask('How do I add YouTube?');
    expect((await ask('it says my channel is not found')).reply).toBeNull();
    expect(tellTeam).toHaveBeenCalledTimes(1);
    expect(db.support_tickets![0]!.auto_state).toBe('person');
    expect((await ask('How do I add my shop link?')).reply).toBeNull(); // still waiting for the team
    reply('Which channel is it?');
    expect((await ask('How do I add my shop link?')).reply).toBeNull();
  });

  it('keeps the topic they picked: something broken is for a person', async () => {
    expect((await ask('How do I add YouTube?', 'bug')).reply).toBeNull();
  });

  it('falls back to a person when the answer cannot be saved', async () => {
    const broken = { from: (n: string) => { if (n === 'ticket_messages') throw new Error('down'); return from(n); } } as any;
    const { reply: r } = await writeSupportMessage(sb, { ...asha, role: 'influencer' }, { message: 'How do I add YouTube?', category: 'other', context: {} }, broken);
    expect(r).toBeNull();
    expect(tellTeam).toHaveBeenCalledTimes(1);
  });
});
