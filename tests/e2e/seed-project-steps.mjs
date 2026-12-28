#!/usr/bin/env node
/**
 * Give one person on DEV a project at every step of the project screen, so each
 * job card and each place on the road can be looked at on a phone. Works for a
 * creator and for a brand; the other side is always an audit persona, never a
 * real person.
 *
 * Nothing here calls the app's API, so no email or push is sent. Every project
 * carries MARK in its proposal_note, and --clean removes those projects, what
 * hangs off them, and their requests, and nothing else.
 *
 *   node --env-file=apps/web/.env.local tests/e2e/seed-project-steps.mjs --email <email>
 *   node --env-file=apps/web/.env.local tests/e2e/seed-project-steps.mjs --email <email> --clean
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
if (!url.includes('jaajosocopoicmqcffuu')) {
  console.error('This script only runs against the dev project. Refusing.');
  process.exit(1);
}
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const args = process.argv.slice(2);
const email = args[args.indexOf('--email') + 1];
/** Names whose sample it is, since the other side is in these projects too. */
const MARK = `seed-project-steps:${email?.toLowerCase()}`;
const H = 3_600_000, D = 24 * H;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const day = (ms) => new Date(Date.now() + ms).toISOString().slice(0, 10);

async function ok(query, what) {
  const { data, error } = await query;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

const FULL = ['collaboration_started', 'project_discussion', 'advance_payment', 'content_planning', 'content_confirmation',
  'shooting_in_progress', 'editing_in_progress', 'sent_for_review', 'revisions', 'final_approval', 'final_payment', 'project_completed'];
/** The checklist rows the steps read, as apps/web/src/lib/project-stage-items.ts seeds them. */
const ITEMS = [
  ['collaboration_started', 'Both parties introduced', 'both', false, false], ['collaboration_started', 'Scope & goals aligned', 'both', true, false],
  ['project_discussion', 'Deliverables agreed in writing', 'both', true, false], ['project_discussion', 'Budget & timeline confirmed', 'both', true, false],
  ['advance_payment', 'Advance / deposit received', 'business', true, true], ['content_planning', 'Content brief / plan shared', 'creator', true, false],
  ['content_confirmation', 'Brand approved the concept', 'business', true, true], ['shooting_in_progress', 'Shooting completed', 'creator', true, false],
  ['editing_in_progress', 'Editing completed', 'creator', true, false], ['sent_for_review', 'Draft submitted for review', 'creator', true, false],
  ['revisions', 'Requested revisions addressed', 'creator', true, false], ['final_approval', 'Brand approved final content', 'business', true, true],
  ['final_payment', 'Final payment received', 'business', true, true],
];

const PLAN = 'Open on the kolam at sunrise, then the saree being draped. The colour gets one close shot in daylight. 40 seconds, Tamil with English captions.';
const DRAFT = 'First cut, 38 seconds. The product comes in at 0:07 and again at the end.';
/** title, stage, and what has already happened in it. */
const STEPS = [
  { title: 'Terrace garden mini series', stage: 'collaboration_started', budget: 24000, advance: 8000 },
  { title: 'Pongal saree reel', stage: 'project_discussion', budget: 40000, advance: 12000 },
  { title: 'Rose serum launch reel', stage: 'advance_payment', budget: 40000, advance: 12000 },
  { title: 'Filter coffee stories', stage: 'advance_payment', budget: 18000, advance: 6000, claim: true },
  { title: 'Hampi travel vlog', stage: 'content_planning', budget: 55000, advance: 20000 },
  { title: 'Silver jewellery lookbook', stage: 'content_confirmation', budget: 32000, advance: 10000, says: [['content_planning', 'creator', PLAN, 'submission']] },
  { title: 'Running shoes morning reel', stage: 'shooting_in_progress', budget: 28000, advance: 8000, says: [['content_planning', 'creator', PLAN, 'submission']] },
  { title: 'Millet snacks taste test', stage: 'editing_in_progress', budget: 22000, advance: 7000 },
  { title: 'Night cream routine', stage: 'sent_for_review', budget: 26000, advance: 8000, sent: true, says: [['sent_for_review', 'creator', DRAFT, 'submission']] },
  { title: 'Kitchen makeover video', stage: 'revisions', budget: 48000, advance: 15000, says: [['sent_for_review', 'creator', DRAFT, 'submission'], ['revisions', 'business', 'Lovely start. Please show the shelf earlier, and make the music softer.', 'change']] },
  { title: 'Monsoon backpack review', stage: 'final_approval', budget: 30000, advance: 9000, says: [['sent_for_review', 'creator', DRAFT, 'submission']] },
  { title: 'Wedding guest makeup reel', stage: 'final_payment', budget: 36000, advance: 11000 },
  { title: 'Handloom day carousel', stage: 'project_completed', budget: 15000, advance: 5000 },
];

function progress(stage, brand, creator, age) {
  const upto = FULL.indexOf(stage);
  const out = {};
  FULL.slice(0, upto).forEach((s, i) => {
    if (s === 'revisions') return;
    const at = ago(age - (age / (upto + 1)) * (i + 1));
    out[s] = { status: 'completed', started_at: at, completed_at: at, owner_signoff_at: at, owner_signoff_by: brand, creator_signoff_at: at, creator_signoff_by: creator };
  });
  out[stage] = { status: 'current', started_at: ago(5 * H) };
  return out;
}

async function who() {
  const me = await ok(db.from('profiles').select('id, name, role').ilike('email', email).maybeSingle(), 'profiles');
  if (!me || !['influencer', 'business_owner'].includes(me.role)) throw new Error('No creator or brand with that email on dev.');
  return me;
}

async function clean() {
  await who();
  const rows = await ok(db.from('campaign_projects').select('id, collab_request_id').eq('proposal_note', MARK), 'campaign_projects');
  const ids = rows.map((r) => r.id);
  if (!ids.length) return console.log('Nothing to remove.');
  for (const t of ['project_payment_claims', 'project_payments', 'project_stage_entries', 'project_stage_items']) await ok(db.from(t).delete().in('project_id', ids), t);
  await ok(db.from('campaign_projects').delete().in('id', ids), 'campaign_projects');
  await ok(db.from('collab_requests').delete().in('id', rows.map((r) => r.collab_request_id).filter(Boolean)), 'collab_requests');
  console.log(`Removed ${ids.length} sample projects.`);
}

// Cloudinary's own public sample files, so a draft on a sample project can be opened and played.
const SAMPLE = 'https://res.cloudinary.com/demo';
const CLIPS = ['samples/sea-turtle', 'samples/elephants', 'docs/walking_talking', 'dog'];
function media(stage_key, kind, project_id) {
  if (kind !== 'submission') return {};
  if (stage_key.startsWith('content_')) return { file_path: `${SAMPLE}/image/upload/samples/ecommerce/accessories-bag.jpg`, file_name: 'Mood board.jpg' };
  return { file_path: `${SAMPLE}/video/upload/${CLIPS[project_id % CLIPS.length]}.mp4`, file_name: 'Draft.mp4' };
}

/** Gives the drafts of projects seeded before the samples had files something to open. */
async function addMedia() {
  const rows = await ok(db.from('campaign_projects').select('id, title').eq('proposal_note', MARK), 'campaign_projects');
  const says = await ok(db.from('project_stage_entries').select('id, project_id, stage_key, kind').in('project_id', rows.map((r) => r.id)).eq('kind', 'submission').is('file_path', null), 'project_stage_entries');
  for (const e of says) {
    await ok(db.from('project_stage_entries').update(media(e.stage_key, e.kind, e.project_id)).eq('id', e.id), 'project_stage_entries');
    console.log(e.project_id, e.stage_key, rows.find((r) => r.id === e.project_id)?.title);
  }
  console.log(`${says.length} entries now have a file.`);
}

async function seed() {
  const me = await who();
  const already = await ok(db.from('campaign_projects').select('id').eq('proposal_note', MARK), 'campaign_projects');
  if (already.length) throw new Error('Already seeded. Run with --clean first.');
  const isBrand = me.role === 'business_owner';
  const others = await ok(db.from('profiles').select('id, name').like('email', isBrand ? 'audit.creator.%@influnet-audit.test' : 'audit.biz.%@influnet-audit.test').order('email'), 'personas');
  if (!others.length) throw new Error('No audit personas on dev. Run seed-personas.mjs first.');

  for (const [i, s] of STEPS.entries()) {
    const other = others[i % others.length].id;
    const brand = isBrand ? me.id : other;
    const creator = isBrand ? other : me.id;
    const done = s.stage === 'project_completed';
    const at = FULL.indexOf(s.stage);
    const age = (6 + at * 2) * D;
    const seen = (stage) => FULL.indexOf(stage) < at;
    const [request] = await ok(db.from('collab_requests').insert({
      from_user_id: brand, to_user_id: creator, message: `${s.title}\n\nWe would like to work with you on this.`, budget: s.budget, status: 'accepted', created_at: ago(age + D), updated_at: ago(age),
    }).select('id'), 'collab_requests');
    const [project] = await ok(db.from('campaign_projects').insert({
      owner_user_id: brand, counterparty_user_id: creator, created_by_user_id: brand, collab_request_id: request.id, proposal_note: MARK,
      title: s.title, deliverables: '1 reel, 2 stories', budget: s.budget, advance_amount: s.advance,
      status: done ? 'completed' : 'active', current_stage: s.stage, stage_progress: progress(s.stage, brand, creator, age),
      owner_confirmed_complete: done, counterparty_confirmed_complete: done, completed_at: done ? ago(D) : null,
      accepted_at: ago(age), start_date: day(-age), due_date: day((8 + i) * D), created_at: ago(age), updated_at: ago((i + 1) * H),
    }).select('id'), 'campaign_projects');
    const project_id = project.id;
    await ok(db.from('project_stage_items').insert(ITEMS.map(([stage_key, label, owner_role, is_required, is_gate], n) => {
      const ticked = seen(stage_key) || (s.sent && stage_key === s.stage);
      return { project_id, stage_key, label, owner_role, is_required, is_gate, position: n, done_at: ticked ? ago(6 * H) : null, done_by: ticked ? (owner_role === 'business' ? brand : creator) : null };
    })), 'project_stage_items');
    const paid = [seen('advance_payment') ? ['advance_payment', s.advance] : null, done ? ['final_payment', s.budget - s.advance] : null].filter(Boolean);
    if (paid.length) await ok(db.from('project_payments').insert(paid.map(([stage_key, rupees], n) => ({
      project_id, stage_key, amount: rupees * 100, currency: 'INR', status: 'paid', payer_id: brand, created_at: ago(age / (n + 2)), paid_at: ago(age / (n + 2)),
    }))), 'project_payments');
    if (s.claim) await ok(db.from('project_payment_claims').insert({ project_id, stage_key: s.stage, amount: s.advance * 100, method: 'upi', reference: 'SAMPLE-UPI-1', claimed_by: brand, created_at: ago(2 * H) }), 'project_payment_claims');
    if (s.says) await ok(db.from('project_stage_entries').insert(s.says.map(([stage_key, by, body, kind], n) => ({
      project_id, stage_key, author_user_id: by === 'business' ? brand : creator, body, kind, created_at: ago((10 - n) * H), ...media(stage_key, kind, project_id),
    }))), 'project_stage_entries');
    console.log(String(project_id).padStart(5), s.stage.padEnd(22), s.title);
  }
}

await (args.includes('--clean') ? clean() : args.includes('--media') ? addMedia() : seed()).catch((e) => { console.error(`${e.message}\nRun with --clean to undo what was written.`); process.exit(1); });
