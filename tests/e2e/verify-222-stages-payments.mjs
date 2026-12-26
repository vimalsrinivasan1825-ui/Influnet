// Migrations 220 to 222 through the real API, as two audit accounts. Makes its
// own projects and removes them. Needs no Management API token.
//   node --env-file=apps/web/.env.local tests/e2e/verify-222-stages-payments.mjs
// Run against a server with NOTIFY_EMAILS_ENABLED=false (launch profile web-e2e).
import { Actor, BASE_URL } from './lib/actor.mjs';
import { CREATORS, BUSINESSES } from './lib/personas.mjs';
import { sb } from './lib/db.mjs';
import { simulateCapturedPayment } from './lib/payments.mjs';

let failed = 0;
const ok = (pass, what, saw) => { if (!pass) failed++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass ? '' : `  saw: ${JSON.stringify(saw)?.slice(0, 300)}`}`); };
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

const brand = new Actor(BUSINESSES.find((p) => p.key === 'mamaearth'));
const creator = new Actor(CREATORS.find((p) => p.key === 'sourav'));
await brand.signIn(); await creator.signIn();
const made = [];
const project = async (current_stage, over = {}) => {
  const row = must(await sb.from('campaign_projects').insert({
    title: 'E2E 222', description: '', status: 'active', current_stage, budget: 5000, advance_amount: 2000,
    owner_user_id: brand.userId, counterparty_user_id: creator.userId, created_by_user_id: brand.userId, ...over,
  }).select('id').single());
  made.push(row.id);
  return row.id;
};
const at = async (id) => must(await sb.from('campaign_projects').select('current_stage, status').eq('id', id).single());
const act = (who, id, body) => who.patch(`/api/projects/${id}`, body);
const openGates = async (id, stage) => {
  await brand.get(`/api/projects/${id}/stage-items`); // makes the checklist
  must(await sb.from('project_stage_items').update({ done_at: new Date().toISOString() }).eq('project_id', id).eq('stage_key', stage).select('id'));
};

console.log(BASE_URL);
try {
  let id = await project('content_planning');
  await openGates(id, 'content_planning');
  let r = await act(creator, id, { action: 'advance' });
  ok(r.status === 409 && (await at(id)).current_stage === 'content_planning', 'one side cannot advance a stage that needs both', r);
  const direct = await creator.client.from('campaign_projects').update({ current_stage: 'content_confirmation' }).eq('id', id).select('id');
  ok(/stage_violation/.test(direct.error?.message ?? ''), 'nor by writing to the database directly', direct);
  r = await act(brand, id, { action: 'signoff' });
  ok(r.status === 200 && (await at(id)).current_stage === 'content_planning', 'brand signs off, still waiting', r);
  r = await act(creator, id, { action: 'signoff' });
  ok(r.status === 200 && (await at(id)).current_stage === 'content_confirmation', 'creator signs off, it moves', r);
  r = await act(brand, id, { action: 'propose_skip' });
  const r2 = await act(creator, id, { action: 'confirm_skip' });
  ok(r.status === 200 && r2.status === 200 && (await at(id)).current_stage === 'shooting_in_progress', 'a skip both agree to works', [r.body, r2.body]);

  id = await project('sent_for_review');
  await openGates(id, 'sent_for_review');
  r = await act(brand, id, { action: 'advance', stage_key: 'revisions' });
  ok(r.status === 200 && (await at(id)).current_stage === 'revisions', 'brand asks for changes', r);
  await openGates(id, 'revisions');
  r = await act(creator, id, { action: 'advance' });
  ok(r.status === 200 && (await at(id)).current_stage === 'sent_for_review', 'creator sends it again', r);

  id = await project('final_payment');
  await openGates(id, 'final_payment');
  const both = await Promise.all([act(brand, id, { action: 'confirm_completion' }), act(creator, id, { action: 'confirm_completion' })]);
  const done = await at(id);
  ok(both.every((x) => x.status === 200) && done.status === 'completed' && done.current_stage === 'project_completed', 'both confirming at the same moment finishes it', [both.map((x) => x.body), done]);

  id = await project('quick_payment', { flow_key: 'short_pay_before', advance_amount: null });
  await openGates(id, 'quick_payment');
  r = await act(brand, id, { action: 'confirm_completion' });
  ok(r.status === 409 && (await at(id)).status === 'active', 'a pay-first project cannot close before delivery', r);

  id = await project('advance_payment');
  const paid = { project_id: id, payer_id: brand.userId, stage_key: 'advance_payment', amount: 200000, currency: 'INR', status: 'paid', paid_at: new Date().toISOString() };
  must(await sb.from('project_payments').insert(paid).select('id'));
  const twice = await sb.from('project_payments').insert(paid).select('id');
  ok(twice.error?.code === '23505', 'a second paid payment for a stage is refused', twice);

  id = await project('advance_payment');
  await brand.get(`/api/projects/${id}/stage-items`);
  const a = await brand.post(`/api/projects/${id}/payments`, { stage_key: 'advance_payment' });
  const b = await brand.post(`/api/projects/${id}/payments`, { stage_key: 'advance_payment' });
  if (a.status === 503) console.log('skip payment order: Razorpay is not configured here');
  else {
    ok(a.status === 200 && a.body.order_id === b.body.order_id, 'asking to pay twice gives the same order', [a.body, b.body]);
    // Two orders that both get captured, as happened before one order was reused.
    const second = `order_e2e_${Date.now()}`;
    must(await sb.from('project_payments').insert({ project_id: id, payer_id: brand.userId, stage_key: 'advance_payment', amount: 200000, currency: 'INR', status: 'created', razorpay_order_id: second }).select('id'));
    const capture = (orderId) => simulateCapturedPayment({ baseUrl: BASE_URL, orderId, paymentId: `pay_${orderId}`, amountPaise: 200000 });
    const first = await capture(a.body.order_id);
    const again = await capture(second);
    const retry = await capture(second);
    const rows = must(await sb.from('project_payments').select('razorpay_order_id, status').eq('project_id', id));
    ok(first.body?.recorded === true && again.body?.recorded === 'duplicate' && retry.body?.already === true, 'the second capture is recorded as a duplicate, once', [first.body, again.body, retry.body]);
    ok(rows.find((x) => x.razorpay_order_id === a.body.order_id)?.status === 'paid' && rows.find((x) => x.razorpay_order_id === second)?.status === 'duplicate', '  and only the first counts as paid', rows);
  }

  r = await creator.get('/api/conversations?limit=1');
  const [chat] = r.body.conversations ?? [];
  if (chat) {
    const text = `E2E preview ${Date.now()}`;
    const sent = await creator.post(`/api/conversations/${chat.id}/messages`, { content: text });
    const seen = (await creator.get('/api/conversations?limit=1')).body.conversations[0];
    ok(sent.ok && seen.messages[0]?.body === text && seen.messages[0].sender_user_id === creator.userId, 'a sent message shows in the list at once', [sent.status, seen]);
    must(await sb.from('messages').delete().eq('body', text).select('id'));
    const was = chat.messages[0]; // put the real last message back
    must(await sb.from('conversations').update({ last_message_at: chat.updated_at, last_message_preview: was?.body ?? null, last_message_sender_id: was?.sender_user_id ?? null }).eq('id', chat.id).select('id'));
  }
  const fake = chat && await creator.client.from('conversations').update({ last_message_preview: 'fake' }).eq('id', chat.id).select('id');
  if (fake) ok(fake.error?.code === '42501', 'nobody can write a preview by hand', fake);
  const purge = await creator.client.rpc('purge_old_rows');
  ok(!!purge.error, 'a signed-in person cannot run the clean-up', purge);
} finally {
  for (const id of made) {
    for (const t of ['project_payments', 'project_stage_items', 'project_stage_entries', 'project_activity']) await sb.from(t).delete().eq('project_id', id);
    must(await sb.from('campaign_projects').delete().eq('id', id).select('id'));
    must(await sb.from('notifications').delete().in('user_id', [brand.userId, creator.userId]).like('link', `%/projects/${id}`).select('id'));
  }
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
