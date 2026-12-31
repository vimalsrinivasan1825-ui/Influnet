/**
 * What one request may leave behind on the server: nothing.
 *
 * On 2026-12-30 the live site ran out of memory twice. In Node, a Supabase
 * client made without `autoRefreshToken: false` starts a 30-second timer that is
 * never stopped, and the timer keeps the client and its request in memory.
 * withAuth() made one per request, about 30 KB each.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const { getUnreadCount } = vi.hoisted(() => ({ getUnreadCount: vi.fn() }));

const SRC = join(__dirname, '../../src');

/** Every `createClient(...)` call from supabase-js in a file, aliases included. */
function serverClientCalls(source: string): string[] {
  const names = new Set<string>();
  for (const m of source.matchAll(/import (?!type)\{([^}]*)\} from '@supabase\/supabase-js'/g)) {
    for (const part of m[1].split(',').map((p) => p.trim())) {
      if (/^createClient\b/.test(part)) names.add(part.split(' as ').pop()!.trim());
    }
  }
  if (/\{ createClient \} = await import\('@supabase\/supabase-js'\)/.test(source)) names.add('createClient');
  if (names.size === 0) return [];
  const calls: string[] = [];
  for (const m of source.matchAll(new RegExp(`(?<![\\w.])(?:${[...names].join('|')})\\s*(?:<[^>(]*>)?\\(`, 'g'))) {
    let end = m.index + m[0].length;
    for (let depth = 1; depth > 0 && end < source.length; end++) {
      if (source[end] === '(') depth++;
      if (source[end] === ')') depth--;
    }
    calls.push(source.slice(m.index, end));
  }
  return calls;
}

describe('Supabase clients on the server', () => {
  it('finds a client however it is imported', () => {
    expect(serverClientCalls(`import { createClient as make } from '@supabase/supabase-js';\nmake(a(), b)`)).toEqual(['make(a(), b)']);
    expect(serverClientCalls(`const { createClient } = await import('@supabase/supabase-js');\ncreateClient(a)`)).toEqual(['createClient(a)']);
  });

  it('never start a refresh timer', () => {
    const missing: string[] = [];
    let checked = 0;
    for (const file of readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(file)) continue;
      for (const call of serverClientCalls(readFileSync(join(SRC, file), 'utf8'))) {
        checked++;
        if (!/autoRefreshToken:\s*false/.test(call)) missing.push(relative(SRC, join(SRC, file)));
      }
    }
    expect(checked).toBeGreaterThan(30);
    expect(missing).toEqual([]);
  });
});

describe('a signed-in request', () => {
  const token = ['{"alg":"HS256"}', JSON.stringify({ sub: 'u1', role: 'authenticated', exp: 4_000_000_000 }), 'x']
    .map((p) => Buffer.from(p).toString('base64url')).join('.');
  const request = () => new Request('http://localhost/api/x', { headers: { Authorization: `Bearer ${token}` } });

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    vi.stubEnv('NEXT_PUBLIC_STREAM_API_KEY', 'k');
    vi.stubEnv('STREAM_API_KEY', 'k');
    vi.stubEnv('STREAM_API_SECRET', 's');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/user')) return Response.json({ id: 'u1', aud: 'authenticated' });
      if (path.endsWith('/profiles')) return Response.json({ role: 'influencer' });
      if (path.endsWith('/get_notification_counts')) return Response.json({ unread: 0, updates: 0, messages: 4 });
      return Response.json(true);
    }));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.doUnmock('@/lib/stream');
  });

  it('leaves no timer running', async () => {
    const { withAuth, callerClient } = await import('@/lib/api');
    const timers = vi.spyOn(globalThis, 'setInterval');
    for (let i = 0; i < 5; i++) {
      expect((await withAuth(request())).ok).toBe(true);
      callerClient(request());
    }
    await new Promise((r) => setTimeout(r, 20)); // the timer starts just after the client is made
    expect(timers).not.toHaveBeenCalled();
  });

  it('logs one short line, without our Stream token, when Stream does not know the person', async () => {
    getUnreadCount.mockRejectedValue(Object.assign(new Error('StreamChat error code 4: no such user'), {
      response: { config: { headers: { Authorization: 'server-token' } } },
    }));
    vi.doMock('@/lib/stream', () => ({ getStreamClient: () => ({ getUnreadCount }) }));
    const lines: unknown[][] = [];
    for (const level of ['error', 'warn', 'log'] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => { lines.push(args); });
    }
    const { GET } = await import('@/app/api/notifications/summary/route');
    const res = await GET(request());
    expect((await res.json()).unread_messages_count).toBe(4); // falls back to our own rows
    const ours = lines.filter((l) => String(l[0]).includes('Stream unread lookup failed'));
    expect(ours).toHaveLength(1);
    expect(ours[0]).toHaveLength(1); // a second argument would be printed whole
    expect(ours[0][0]).toContain('no such user');
    expect(ours[0][0]).not.toContain('server-token');
  });
});

describe('the shared Stream client', () => {
  it('forgets a conversation once it is read, and still returns its last message', async () => {
    vi.stubEnv('STREAM_API_KEY', 'k');
    vi.stubEnv('STREAM_API_SECRET', 's');
    const { getStreamClient } = await import('@/lib/stream');
    const client = getStreamClient();
    vi.spyOn(client, 'post').mockResolvedValue({
      channels: [{
        channel: { id: 'conv_1', type: 'messaging', cid: 'messaging:conv_1', config: {} },
        messages: [{ id: 'm1', text: 'hello', user: { id: 'u1' }, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }],
        members: [], read: [], pinned_messages: [],
      }],
    } as never);
    const [channel] = await client.queryChannels({}, {}, { message_limit: 1, state: true, watch: false });
    expect(channel.state.messages.at(-1)).toMatchObject({ text: 'hello', user: { id: 'u1' } });
    expect(Object.keys(client.activeChannels)).toEqual([]);
    vi.unstubAllEnvs();
  });
});
