import { beforeEach, describe, expect, it, vi } from 'vitest';
import { noteBuild, parseBuildHeader } from '@/lib/account-sessions';

const UPDATE = '01a2c666-6237-74a8-94cb-c3ae2b189f78';
const FULL = `v=1.0.3&b=17&os=26.1&u=${UPDATE}&ut=2026-12-30T10%3A02%3A08.311Z&c=2026-12-30T09%3A59%3A27Z`;

describe('parseBuildHeader', () => {
  it('reads everything the app sends', () => {
    expect(parseBuildHeader(FULL)).toEqual({
      version: '1.0.3', build: '17', os: '26.1', update: UPDATE,
      updatedAt: '2026-12-30T10:02:08.311Z', codeBuiltAt: '2026-12-30T09:59:27.000Z',
    });
  });

  it('has no update on a phone still running its store build', () => {
    expect(parseBuildHeader('v=1.0.3&b=17&c=2026-12-27T09%3A41%3A41Z')).toMatchObject({ update: null, updatedAt: null, build: '17' });
  });

  it('drops parts that are not what they should be', () => {
    expect(parseBuildHeader('v=1.0.3&b=<script>&u=not-an-id&ut=soon')).toMatchObject({ version: '1.0.3', build: null, update: null, updatedAt: null });
    expect(parseBuildHeader('hello')).toBeNull();
    expect(parseBuildHeader(null)).toBeNull();
    expect(parseBuildHeader(`v=1.0.3&x=${'a'.repeat(500)}`)).toBeNull();
  });
});

describe('noteBuild', () => {
  let session = 0;
  const token = () => `Bearer x.${Buffer.from(JSON.stringify({ session_id: `s${session}`, sub: 'u1' })).toString('base64url')}.y`;
  const req = (build: string | null) =>
    new Request('https://x.test/api', { headers: { Authorization: token(), ...(build ? { 'x-influnet-build': build } : {}) } });
  const db = (answer: unknown = { data: true, error: null }) => ({ rpc: vi.fn(async () => answer) }) as any;
  beforeEach(() => { session += 1; });

  it('saves once, and again as soon as the phone takes an update', async () => {
    const supabase = db();
    await noteBuild(supabase, req('v=1.0.3&b=17'));
    await noteBuild(supabase, req('v=1.0.3&b=17'));
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    await noteBuild(supabase, req(FULL));
    expect(supabase.rpc).toHaveBeenLastCalledWith('note_session_build', expect.objectContaining({ p_build: '17', p_update: UPDATE }));
    expect(supabase.rpc).toHaveBeenCalledTimes(2);
  });

  it('asks nothing for a browser or an older app', async () => {
    const supabase = db();
    await noteBuild(supabase, req(null));
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('does not fail the request when the database is behind or down', async () => {
    await expect(noteBuild(db({ data: null, error: { message: 'does not exist' } }), req(FULL))).resolves.toBeUndefined();
    session += 1;
    await expect(noteBuild({ rpc: vi.fn(async () => { throw new Error('down'); }) } as any, req(FULL))).resolves.toBeUndefined();
  });
});
