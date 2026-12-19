// Verifies migrations 204/205 against a running server: request hold rules,
// the admin Statistics view and the user-page stats, and that both admin
// reads are refused to a non-admin. Run with
//   E2E_BASE_URL=https://dev.influnet.io node --env-file=apps/web/.env.local tests/e2e/verify-205-people-stats.mjs
// Insights answer {module, data: {rows}}, not {rows}.
// Sends no email: the test request is inserted directly (no trigger notifies
// since 165), holding notifies nobody, and the request is deleted at the end.
import { createClient } from '@supabase/supabase-js';
import { Actor } from './lib/actor.mjs';
import { TEST_ADMIN } from './lib/config.mjs';
import { personaByKey } from './lib/personas.mjs';

const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
let pass = 0, fail = 0;
const check = (name, ok, seen) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (saw: ${JSON.stringify(seen)})`}`); };

const admin = new Actor({ key: 'admin', role: 'admin', ...TEST_ADMIN });
const creator = new Actor(personaByKey('nisha'));
const brand = new Actor(personaByKey('wakefit'));
await Promise.all([admin.signIn(), creator.signIn(), brand.signIn()]);

// Clear any leftover open request from an earlier run.
await svc.from('collab_requests').delete().eq('from_user_id', brand.userId).eq('to_user_id', creator.userId).in('status', ['pending', 'on_hold']);
const { data: req, error } = await svc.from('collab_requests')
  .insert({ from_user_id: brand.userId, to_user_id: creator.userId, message: 'verify-205 test request\n\nSafe to ignore.', status: 'pending' })
  .select('id').single();
if (error) throw error;

try {
  let r = await brand.api('PATCH', '/api/collabs', { id: req.id, status: 'on_hold' });
  check('sender cannot hold', r.status === 403, r.status);

  r = await creator.api('PATCH', '/api/collabs', { id: req.id, status: 'on_hold' });
  check('recipient holds a pending request', r.status === 200 && r.body?.collab?.status === 'on_hold', r.status);

  const dup = await svc.from('collab_requests').insert({ from_user_id: brand.userId, to_user_id: creator.userId, message: 'dup', status: 'pending' });
  check('a held request still blocks a duplicate', dup.error?.code === '23505', dup.error?.code);

  r = await creator.api('PATCH', '/api/collabs', { id: req.id, status: 'on_hold' });
  check('holding twice is refused', r.status === 409, r.status);

  r = await brand.api('GET', '/api/collabs');
  const seen = (r.body?.collabs ?? []).find((c) => c.id === req.id);
  check('sender sees "on_hold"', seen?.status === 'on_hold' && seen?.deal_state === 'on_hold', seen?.status);

  r = await creator.api('PATCH', '/api/collabs', { id: req.id, status: 'pending' });
  check('recipient resumes it', r.status === 200 && r.body?.collab?.status === 'pending', r.status);
  await creator.api('PATCH', '/api/collabs', { id: req.id, status: 'on_hold' });

  r = await admin.api('GET', `/api/admin/insights/customers?search=nishaanand&limit=5`);
  const row = (r.body?.data?.rows ?? []).find((x) => x.id === creator.userId);
  check('directory returns the statistics', r.status === 200 && row && 'followers' in row && 'invoices' in row && 'social_handles' in row, r.status);
  check('directory counts the held request', row?.requests_on_hold >= 1, row?.requests_on_hold);
  check('directory counts profile views', row?.profile_views >= 1, row?.profile_views);
  check('directory row carries the username for the link', row?.username === 'nishaanand', row?.username);

  r = await admin.api('GET', `/api/admin/insights/customers?sort=views&limit=3`);
  check('sort by profile views works', r.status === 200 && Array.isArray(r.body?.data?.rows), r.status);

  r = await admin.api('GET', `/api/admin/users/${creator.userId}`);
  check('user page has stats', r.status === 200 && r.body?.stats?.requests_on_hold >= 1, r.body?.stats);
  check('user page has the username', r.body?.user?.username === 'nishaanand', r.body?.user?.username);

  r = await admin.api('GET', `/api/admin/users/${brand.userId}`);
  check('business user page has stats and username', r.status === 200 && r.body?.stats?.requests_sent >= 1 && !!r.body?.user?.username, { s: r.body?.stats?.requests_sent, u: r.body?.user?.username });

  r = await creator.api('GET', `/api/admin/insights/customers`);
  check('non-admin refused the directory', r.status === 401 || r.status === 403, r.status);
  r = await creator.api('GET', `/api/admin/users/${creator.userId}`);
  check('non-admin refused the user page', r.status === 401 || r.status === 403, r.status);

  const direct = await creator.client.rpc('admin_user_stats', { p_user_id: creator.userId });
  check('non-admin refused admin_user_stats over PostgREST', !!direct.error, direct.error?.code);
} finally {
  await svc.from('collab_requests').delete().eq('id', req.id);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
