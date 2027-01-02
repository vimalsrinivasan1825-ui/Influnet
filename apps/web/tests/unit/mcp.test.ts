import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { callerClient, mcpReadRequest, secondFactorAt, withAdmin } from '@/lib/api';
import { MODULES } from '@/lib/admin-insights';
import { appForRedirect, readConnectParams } from '@/lib/mcp/oauth';
import { fit, scrub, scrubText } from '@/lib/mcp/scrub';
import { sqlProblem } from '@/lib/mcp/sql';
import { TOOLS, toolList } from '@/lib/mcp/tools';

const MIGRATION = ['265_claude_mcp', '286_reminder_report', '294_push_answers', '307_gst_email_and_state_counts'].map((f) => readFileSync(join(process.cwd(), `../../supabase/migrations/${f}.sql`), 'utf8')).join('\n');

describe('where a sign-in code may be sent', () => {
  it('only Claude and this computer', () => {
    expect(appForRedirect('https://claude.ai/api/mcp/auth_callback')).toBe('claude');
    expect(appForRedirect('http://localhost:54321/callback')).toBe('this_computer');
    expect(appForRedirect('http://127.0.0.1:8080/callback')).toBe('this_computer');
    for (const bad of [
      'https://claude.ai/api/mcp/auth_callback?x=1', 'https://claude.ai.evil.example/api/mcp/auth_callback', 'http://claude.ai/api/mcp/auth_callback',
      'http://localhost/callback', 'http://localhost:1@evil.example/callback', 'http://localhost.evil.example:80/callback', 'http://localhost:80/callback#x',
      'http://localhost:80/callback\n', 'https://localhost:80/callback', '', null, ['https://claude.ai/api/mcp/auth_callback'],
    ]) expect(appForRedirect(bad), String(bad)).toBeNull();
  });

  it('a request without PKCE is refused', () => {
    const good = { response_type: 'code', client_id: 'influnet-claude', redirect_uri: 'http://localhost:1/callback', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256' };
    expect(readConnectParams(good)).toMatchObject({ app: 'this_computer' });
    expect(readConnectParams({ ...good, code_challenge_method: 'plain' })).toHaveProperty('problem');
    expect(readConnectParams({ ...good, code_challenge: undefined })).toHaveProperty('problem');
    expect(readConnectParams({ ...good, resource: 'https://evil.example/api/mcp' })).toHaveProperty('problem');
  });
});

describe('what leaves for Claude', () => {
  it('hides emails, phone numbers and keys inside ordinary text', () => {
    for (const secret of ['a.b+c@mail.co.in', '9812345678', '+91 98123 45678', '098123-45678', '+44 7911 123456', 'eyJabc.def.ghi', 'rzp_live_abcdefghijkl', '103.21.44.9']) {
      expect(scrubText(`Hi ${secret}, ok?`), secret).toMatch(/^Hi \[\w+ hidden\], ok\?$/);
    }
  });

  it('leaves ids, dates and amounts alone', () => {
    for (const plain of ['3fd353a1-38d4-4d72-8b98-d6c8998947b9', '98123456-7890-4123-8123-456789012345', '2026-12-31T10:15:30.123456+00:00', 'Rs 1,25,000', 'version 1.0.2', '1735639200000']) {
      expect(scrubText(plain)).toBe(plain);
    }
  });

  it('hides private fields by name, at any depth', () => {
    const out = JSON.stringify(scrub({ rows: [{ email: 'x', phone: 'y', pay_token: 'abc', name: 'Asha', nested: { api_key: 'k', otp: '123456' } }] }));
    expect(out).toContain('Asha');
    for (const gone of ['"x"', '"y"', 'abc', '"k"', '123456']) expect(out).not.toContain(gone);
  });

  it('a long answer is shortened, still readable, and says so', () => {
    const text = fit({ rows: Array.from({ length: 5000 }, (_, i) => ({ i, name: 'x'.repeat(40) })) });
    expect(text.length).toBeLessThan(61_000);
    expect(text).toContain('[Shortened');
    expect(JSON.parse(text.split('\n[Shortened')[0]!).rows.length).toBeGreaterThan(100);
  });
});

describe('query_data', () => {
  it('lets ordinary questions through', () => {
    for (const sql of [
      'select role, count(*) from profiles group by role',
      "with t as (select date_trunc('day', created_at) d from campaigns) select d, count(*) from t group by 1 order by 1",
      "select name from profiles where name = 'O''Brien; -- delete'",
      "select id, rank() over (partition by role order by created_at) from profiles where role in ('influencer')",
    ]) expect(sqlProblem(sql), sql).toBeNull();
  });

  it('refuses writes, hidden function names and a second query', () => {
    for (const sql of [
      'delete from profiles', 'select 1; select 2', 'select 1 -- x', 'select/**/1', 'select get_own_profile()', 'select get_own_profile\n()',
      'select "get_own_profile"()', "select set_config('a','b',true)", 'select pg_sleep(1)', 'select $$x$$', "select E'\\''", "select U&'x'",
      'select * into x from profiles', 'with x as (delete from profiles returning 1) select * from x', "select 'open", 'explain select 1',
      'select current_setting(\'x\')', 'select lo_import(\'/etc/passwd\')', 'select ｇet(1)',
    ]) expect(sqlProblem(sql), sql).not.toBeNull();
  });
});

describe('the inside door', () => {
  it('a request from outside cannot pretend to be it', async () => {
    const real = mcpReadRequest('/api/admin/users', { id: 'u', email: 'e' });
    const copy = new Request(real);
    const res = await withAdmin(copy);
    expect(res.ok).toBe(false);
  });

  it('the caller client can only run listed reports', () => {
    const client = callerClient(mcpReadRequest('/x', { id: 'u', email: 'e' }));
    expect(Object.keys(client)).toEqual(['rpc']);
  });

  it('a sign-in without the authenticator app has no second factor time', () => {
    const jwt = (claims: object) => `Bearer x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
    const at = (claims: object) => secondFactorAt(new Request('http://x', { headers: { Authorization: jwt(claims) } }));
    expect(at({ aal: 'aal1', amr: [{ method: 'password', timestamp: 5 }] })).toBe(0);
    expect(at({ aal: 'aal2', amr: [{ method: 'password', timestamp: 9 }, { method: 'totp', timestamp: 7 }] })).toBe(7);
    expect(at({})).toBe(0);
  });
});

describe('the tools', () => {
  it('only propose_action saves anything', () => {
    expect(toolList().filter((t) => !t.annotations.readOnlyHint).map((t) => t.name)).toEqual(['propose_action']);
    expect(Object.keys(TOOLS).length).toBe(toolList().length);
  });

  // A new admin report must be added to mcp_report()'s list, or Claude gets "forbidden".
  it('every admin report is on the database list', () => {
    const missing = Object.values(MODULES).map((m) => m.rpc).filter((rpc) => !MIGRATION.includes(`'${rpc}'`));
    expect(missing).toEqual([]);
  });
});
