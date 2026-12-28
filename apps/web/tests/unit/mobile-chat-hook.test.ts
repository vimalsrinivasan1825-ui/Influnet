// @vitest-environment jsdom
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The app's conversation, driven without a phone: apps/mobile/lib/use-chat.ts
 * with a pretend Stream, disk and API.
 */
const disk = vi.hoisted(() => new Map<string, unknown>());
const net = vi.hoisted(() => ({ channel: null as any, held: null as any, deal: {} as any }));

// The app has its own copy of React; hooks need the one that draws them.
vi.mock('../../../mobile/node_modules/react/index.js', () => import('react'));
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return { useFocusEffect: (fn: () => void) => useEffect(fn, [fn]) };
});
vi.mock('../../../mobile/lib/api', () => ({
  endpoints: {
    listMessages: async () => ({ ok: true, data: { messages: [] } }),
    getDeal: async () => net.deal,
    markConversationNotificationsRead: async () => ({ ok: true }),
  },
}));
vi.mock('../../../mobile/lib/realtime', () => ({ useLiveRefresh: () => {}, useProposalLive: () => {} }));
vi.mock('../../../mobile/lib/notification-summary', () => ({ useNotificationSummary: { getState: () => ({ refresh: async () => {} }) } }));
vi.mock('../../../mobile/lib/boot-cache', () => ({
  snapshotUser: () => 'me',
  readSnapshot: async (_u: string, name: string) => JSON.parse(JSON.stringify(disk.get(name) ?? null)),
  writeSnapshot: (_u: string, name: string, data: unknown) => void disk.set(name, JSON.parse(JSON.stringify(data))),
  dropSnapshot: (_u: string, name: string) => void disk.delete(name),
}));
vi.mock('../../../mobile/lib/stream', () => ({
  isStreamConfigured: () => true,
  getLastStreamFailureReason: () => 'handshake_failed',
  heldConversationChannel: () => net.held,
  getConversationChannel: async () => net.channel,
}));

const HOOK = '../../../mobile/lib/use-chat';
const CACHE = '../../../mobile/lib/chat-cache';
const wire = (id: string, text: string, user = 'them', min = 0) => ({ id, text, user: { id: user }, status: 'received', created_at: new Date(Date.parse('2026-12-27T08:00:00Z') + min * 60_000) });

function fakeChannel(messages: any[]) {
  const on: [string, (e: any) => void][] = [];
  const listen = (type: string, fn: (e: any) => void) => (on.push([type, fn]), { unsubscribe: () => {} });
  const sent: any[] = [];
  const channel: any = {
    sent,
    emit: (type: string, e: any = {}) => on.filter(([t]) => t === type).forEach(([, fn]) => fn(e)),
    state: { latestMessages: messages, members: { me: {}, them: { user: { id: 'them', online: true } } }, read: {}, typing: {} },
    getClient: () => ({ userID: 'me', on: listen }),
    on: listen,
    watch: async () => {},
    markRead: async () => {},
    keystroke: async () => {},
    stopTyping: async () => {},
    sendMessage: vi.fn(async (m: any) => {
      sent.push(m);
      return { message: wire(m.id, m.text, 'me', 100 + sent.length) };
    }),
    query: async () => ({ messages: [] }),
  };
  return channel;
}

let chat: any;
let root: ReturnType<typeof createRoot> | null = null;
const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open() {
  const { useChat } = await import(/* @vite-ignore */ HOOK);
  root = createRoot(document.createElement('div'));
  const Screen = () => ((chat = useChat('c1', 'me')), null);
  act(() => root!.render(createElement(Screen)));
}
const close = () => act(() => { root?.unmount(); root = null; });
const texts = () => chat.messages.map((m: any) => `${m.body}${m.status ? `:${m.status}` : ''}`);

beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).__DEV__ = false;
  vi.useFakeTimers();
  disk.clear();
  net.channel = net.held = null;
  net.deal = { ok: true, data: { other_user_id: 'them' } };
  (await import(/* @vite-ignore */ CACHE)).forgetChats();
});
afterEach(() => { close(); vi.useRealTimers(); });

describe('a conversation in the app', () => {
  it('shows a chat the inbox already holds on the very first draw', async () => {
    net.held = net.channel = fakeChannel([wire('1', 'hello')]);
    await open();
    expect(texts()).toEqual(['hello']);
    expect(chat.loading).toBe(false);
  });

  it('writes before the connection is up, and sends in order when it is', async () => {
    await open();
    await settle(10);
    act(() => { chat.send('one', [], null); chat.send('two', [], null); });
    expect(texts()).toEqual(['one:sending', 'two:sending']);
    expect(chat.error).toMatch(/No connection/);
    net.channel = fakeChannel([wire('1', 'hello')]);
    await settle(4_000);
    expect(net.channel.sent.map((m: any) => m.text)).toEqual(['one', 'two']);
    expect(texts()).toEqual(['hello', 'one', 'two']);
    expect(chat.error).toBeNull();
  });

  it('opens on the saved copy with no signal, unsent message and draft included', async () => {
    net.channel = fakeChannel([wire('1', 'hello')]);
    await open();
    await settle(1_000);
    close();
    (await import(/* @vite-ignore */ CACHE)).forgetChats();
    net.channel = null;
    net.deal = { ok: false };
    await open();
    await settle(10);
    expect(texts()).toEqual(['hello']);
    act(() => { chat.send('later', [], null); chat.onDraft('half a thou'); });
    await settle(1_000);
    close();
    (await import(/* @vite-ignore */ CACHE)).forgetChats();
    await open();
    await settle(10);
    expect(texts()).toEqual(['hello', 'later:sending']);
    expect(chat.savedDraft).toBe('half a thou');
  });

  it('does not post twice when only the answer was lost', async () => {
    net.held = net.channel = fakeChannel([]);
    const channel = net.channel;
    channel.sendMessage.mockImplementationOnce(async (m: any) => {
      channel.state.latestMessages = [wire(m.id, m.text, 'me', 5)];
      throw new Error('timeout of 3000ms exceeded');
    }).mockImplementationOnce(async () => { throw Object.assign(new Error('Message with id already exists'), { status: 400 }); });
    await open();
    act(() => chat.send('once', [], null));
    await settle(3_000);
    expect(channel.sendMessage).toHaveBeenCalledTimes(2);
    expect(texts()).toEqual(['once']);
  });

  it('says so when the server refuses, and tries again on a tap', async () => {
    net.held = net.channel = fakeChannel([]);
    net.channel.sendMessage.mockImplementationOnce(async () => { throw Object.assign(new Error('Not allowed'), { status: 403 }); });
    await open();
    act(() => chat.send('hey', [], null));
    await settle(10);
    expect(texts()).toEqual(['hey:failed']);
    act(() => chat.resend(chat.messages[0]));
    await settle(10);
    expect(texts()).toEqual(['hey']);
  });

  it('shows typing, edits and deletes as they happen', async () => {
    net.held = net.channel = fakeChannel([wire('1', 'hello')]);
    await open();
    act(() => net.channel.emit('typing.start', { user: { id: 'them' } }));
    expect(chat.typing).toBe(true);
    act(() => net.channel.emit('message.new', { message: wire('2', 'typed', 'them', 1) }));
    expect(chat.typing).toBe(false);
    act(() => net.channel.emit('message.updated', { message: wire('2', 'fixed', 'them', 1) }));
    act(() => net.channel.emit('message.deleted', { message: { ...wire('1', ''), type: 'deleted' } }));
    expect(texts()).toEqual(['', 'fixed']);
    expect(chat.messages[0].deleted).toBe(true);
  });

  it('reads back to an older message so it can take a reaction', async () => {
    net.held = net.channel = fakeChannel([wire('9', 'new', 'them', 500)]);
    const full = Array.from({ length: 30 }, (_, i) => wire(`m${i}`, `middle ${i}`, 'them', 300 + i));
    const pages = [full, [wire('1', 'first', 'them', 0)]];
    net.channel.query = vi.fn(async () => ({ messages: pages.shift() ?? [] }));
    await open();
    const copy = { ...chat.messages[0], id: 'our-uuid', body: 'first', created_at: wire('', '', '', 0).created_at.toISOString() };
    let real: any;
    await act(async () => { real = await chat.locate(copy); });
    expect(real?.id).toBe('1');
  });

  it('quotes the request card in its own words', async () => {
    net.held = net.channel = fakeChannel([]);
    await open();
    act(() => chat.send('Yes please', [], { id: 'request:1', body: 'Two reels', sender_user_id: 'them' } as any));
    await settle(10);
    const sent = net.channel.sendMessage.mock.calls[0][0];
    expect(sent.quoted_message_id).toBeUndefined();
    expect(sent.copied_quote).toEqual({ body: 'Two reels', sender_user_id: 'them' });
  });
});
