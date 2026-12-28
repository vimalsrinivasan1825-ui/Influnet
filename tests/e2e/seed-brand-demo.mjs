#!/usr/bin/env node
/**
 * Give one BRAND on DEV a busy account: campaigns with applicants, requests in
 * every state, terms waiting for an answer, chats, profile views and
 * notifications. The brand twin of seed-ui-demo.mjs. Projects at every stage
 * come from seed-project-steps.mjs; run that FIRST, and this links each of those
 * projects to its chat.
 *
 * The other side is always an audit persona, never a real person. Nothing here
 * calls the app's API, so no email or push is sent. Chat messages go to Stream
 * BEFORE the conversation exists in Postgres, so the webhook ignores them.
 *
 * Every row's id is kept in state/seed-brand-demo-<user id>.json; --clean deletes those
 * ids and nothing else. The brand's own profile is never edited.
 *
 *   node --env-file=apps/web/.env.local tests/e2e/seed-brand-demo.mjs --email <brand email> [--clean]
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { StreamChat } from 'stream-chat';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
if (!url.includes('jaajosocopoicmqcffuu')) {
  console.error('This script only runs against the dev project. Refusing.');
  process.exit(1);
}
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stream = StreamChat.getInstance(process.env.STREAM_API_KEY, process.env.STREAM_API_SECRET);
const args = process.argv.slice(2);
const email = args[args.indexOf('--email') + 1];
const M = 60_000, H = 60 * M, D = 24 * H;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const ahead = (ms) => ago(-ms);
const day = (iso) => iso.slice(0, 10);

let STATE;
const made = [];
const save = () => fs.writeFileSync(STATE, JSON.stringify(made, null, 1));
async function add(table, rows, key = 'id') {
  const { data, error } = await db.from(table).insert(rows).select(key);
  if (error) throw new Error(`${table}: ${error.message}`);
  made.push({ table, key, ids: data.map((r) => r[key]) });
  save();
  return data.map((r) => r[key]);
}

async function clean() {
  if (!fs.existsSync(STATE)) return console.log('Nothing recorded, nothing to remove.');
  for (const { table, key, ids } of JSON.parse(fs.readFileSync(STATE, 'utf8')).reverse()) {
    if (table === 'stream') await stream.deleteChannels(ids.map((id) => `messaging:conv_${id}`), { hard_delete: true });
    else {
      const { error } = await db.from(table).delete().in(key, ids);
      if (error) throw new Error(`${table}: ${error.message}`);
    }
    console.log(`removed ${ids.length} ${table}`);
  }
  fs.unlinkSync(STATE);
}

async function seed(me) {
  if (fs.existsSync(STATE)) throw new Error('Already seeded. Run --clean first.');
  const { data: personas } = await db.from('profiles').select('id, name, email').like('email', 'audit.creator.%@influnet-audit.test');
  const C = Object.fromEntries((personas ?? []).map((p) => [p.email.split('.')[2].split('@')[0], p]));
  for (const k of ['arjun', 'kiran', 'masoom', 'nagma', 'nisha', 'sourav']) if (!C[k]) throw new Error(`Persona ${k} is missing. Run seed-personas.mjs first.`);

  // ── Campaigns: three live, one draft, one closed ──
  const campaign = (title, description, deliverables, categories, platforms, lo, hi, status, left, posted) => ({
    business_user_id: me.id, title, description, deliverables, categories, platforms, budget_min: lo, budget_max: hi, currency: 'INR', location: 'Tamil Nadu',
    status, created_at: ago((posted + 1) * D), published_at: status === 'draft' ? null : ago(posted * D),
    expires_at: status === 'draft' ? null : ahead(left * D), applications_close_at: status === 'draft' ? null : ahead(left * D),
    starts_on: day(ahead((left + 4) * D)), delivery_by: day(ahead((left + 25) * D)), follower_min: 5000,
  });
  const campaigns = await add('campaigns', [
    campaign('Smart desk lamp: study night', 'Show one real study night with our smart desk lamp. Start with your usual light, then switch. We want your own desk, not a set.', '1 Reel, 2 Stories', ['tech', 'lifestyle'], ['instagram'], 15000, 25000, 'live', 14, 3),
    campaign('Pongal at home with smart plugs', 'Film how your family gets the house ready for Pongal, with our smart plugs running the lights and the music.', '1 YouTube Short, 1 Reel', ['tech', 'lifestyle'], ['instagram', 'youtube'], 20000, 35000, 'live', 8, 5),
    campaign('Fitness band: 21 day streak', 'Wear the band for 21 days and share how your sleep and steps change. Show the bad days too.', '3 Reels, 3 Stories', ['fitness', 'tech'], ['instagram'], 30000, 50000, 'live', 21, 1),
    campaign('Summer cooler launch', 'Launch film for our small room cooler. Dates to be decided.', '1 Reel', ['tech'], ['instagram'], 18000, 28000, 'draft', 30, 1),
    campaign('Deepavali gift box unboxing', 'Unbox our Deepavali tech gift box with your family.', '1 Reel, 3 Stories', ['tech', 'lifestyle'], ['instagram'], 12000, 20000, 'closed', -45, 75),
  ]);
  const apply = (c, who, pitch, proposed_rate, status, ms) => ({ campaign_id: campaigns[c], creator_user_id: C[who].id, pitch, proposed_rate, status, created_at: ago(ms), resolved_at: ['accepted', 'declined'].includes(status) ? ago(ms / 2) : null });
  await add('campaign_applications', [
    apply(0, 'nisha', 'I write my recipes at night at a small desk. I can show the lamp while I plan the next day of cooking.', 16000, 'applied', 4 * H),
    apply(0, 'arjun', 'I plan client workouts late at night. Happy to film one honest evening, before and after.', 24000, 'shortlisted', 20 * H),
    apply(0, 'kiran', 'We get power cuts in the village. It would be a real test for the lamp.', 18000, 'applied', 30 * H),
    apply(0, 'nagma', 'I can do a study night with my sister, with quick cuts and a light change on the beat.', 25000, 'accepted', 2 * D),
    apply(1, 'masoom', 'A festive home film with my family, shot in warm evening light.', 35000, 'shortlisted', 26 * H),
    apply(1, 'sourav', 'My whole family is in my vlogs. The lights and music will fit in naturally.', 35000, 'applied', 3 * D),
    apply(1, 'nisha', 'Pongal cooking from 5 am, with the plug starting the kitchen lights.', 20000, 'declined', 4 * D),
    apply(2, 'arjun', 'I track sleep for all my clients. I will share the full 21 days, with the numbers.', 45000, 'applied', 5 * H),
    apply(4, 'masoom', 'Unboxing with my son on Deepavali morning.', 20000, 'accepted', 70 * D),
  ]);

  // ── Requests sent, in every state ──
  const request = (who, message, budget, status, ms) => ({ from_user_id: me.id, to_user_id: C[who].id, message, budget, status, created_at: ago(ms), updated_at: ago(ms / 2) });
  const requests = await add('collab_requests', [
    request('sourav', 'Smart home tour vlog\n\nWe would love a tour of your home with our smart plugs and lamp in daily use.', 60000, 'pending', 3 * H),
    request('nagma', 'Dance reel with smart lights\n\nOne Reel where the lights change with the music.', 28000, 'pending', 28 * H),
    request('kiran', 'Village test: solar lamp\n\nOne video testing our solar lamp for a week.', 15000, 'on_hold', 4 * D),
    request('nisha', 'Kitchen timer stories\n\nThree Stories with our smart kitchen timer.', 9000, 'declined', 9 * D),
    request('masoom', 'Travel charger lookbook\n\nA travel lookbook with our small charger.', 32000, 'cancelled', 12 * D),
    request('arjun', 'Morning workout with the fitness band\n\nTwo Reels on your morning workout, with the band on screen.', 38000, 'accepted', 2 * D),
    request('nagma', 'Study night with the desk lamp\n\nTwo Reels and three Stories for our desk lamp launch.', 25000, 'accepted', 30 * H),
  ]);

  // ── Chats. true = the brand is speaking ──
  const chats = {
    arjun: [40 * M, [[true, 'Hi Arjun, thanks for accepting. We want two Reels with the fitness band.'], [false, 'Happy to. Do you want the numbers on screen?'], [true, 'Yes, steps and heart rate if you can.'], [false, 'Easy. Can the band reach me by Friday?'], [true, 'It ships tomorrow. I have sent the terms, please check them.']]],
    nagma: [2 * H, [[true, 'Hi Nagma! Loved your last dance reel.'], [false, 'Thank you! The lamp idea is fun.'], [false, 'I have sent you my terms. Two Reels and three Stories.'], [false, 'Can you confirm today? I have a free slot this weekend.']]],
    masoom: [5 * H, [[true, 'The first cut looks lovely.'], [false, 'So glad you like it! Any changes?'], [true, 'Can the product come in a little earlier?'], [false, 'Sure, I will send a new version tonight.']]],
    nisha: [9 * H, [[false, 'The plan is up in the project. Please have a look.'], [true, 'Reading it now. The kitchen opening is great.'], [false, 'Thank you! I will start shooting after your OK.']]],
    kiran: [26 * H, [[true, 'Did the parcel reach you?'], [false, 'Yes, today morning. All in good condition.'], [true, 'Perfect. Take your time with the shoot.']]],
    sourav: [3 * D, [[false, 'The video crossed 2 lakh views!'], [true, 'That is amazing. Thank you, Sourav.'], [false, 'Let us do another one soon.'], [true, 'Yes, I will send a request this week.']]],
  };
  const keys = Object.keys(chats);
  const conv = Object.fromEntries(keys.map((k) => [k, randomUUID()]));
  // An upsert replaces the whole Stream user, photo included, so only add the missing ones.
  const { users } = await stream.queryUsers({ id: { $in: [me.id, ...keys.map((k) => C[k].id)] } });
  const known = new Set(users.map((u) => u.id));
  const missing = [me, ...keys.map((k) => C[k])].filter((p) => !known.has(p.id));
  if (missing.length) await stream.upsertUsers(missing.map((p) => ({ id: p.id, name: p.name })));
  made.push({ table: 'stream', ids: Object.values(conv) }); save();
  await Promise.all(keys.map(async (k) => {
    const ch = stream.channel('messaging', `conv_${conv[k]}`, { members: [me.id, C[k].id], created_by_id: me.id });
    await ch.create();
    for (const [mine, text] of chats[k][1]) await ch.sendMessage({ text, user_id: mine ? me.id : C[k].id }, { skip_push: true });
    if (!['nagma', 'nisha'].includes(k)) await ch.markRead({ user_id: me.id });
  }));
  await new Promise((r) => setTimeout(r, 12_000)); // let the webhook see "not a participant"
  await add('conversations', keys.map((k) => ({ id: conv[k], created_at: ago(20 * D), updated_at: ago(chats[k][0]) })));
  await add('messages', keys.flatMap((k) => chats[k][1].map(([mine, body], i, all) => ({
    conversation_id: conv[k], sender_user_id: mine ? me.id : C[k].id, body, created_at: ago(chats[k][0] + (all.length - 1 - i) * 11 * M),
  }))));
  await add('conversation_participants', keys.flatMap((k) => [me.id, C[k].id].map((user_id) => ({ conversation_id: conv[k], user_id }))), 'conversation_id');

  // ── Terms: one waiting for the creator, one waiting for this brand ──
  await add('project_proposals', [
    { collab_request_id: requests[5], conversation_id: conv.arjun, proposed_by: me.id, status: 'pending', title: 'Morning workout with the fitness band', description: 'Two Reels on a real morning workout, with steps and heart rate on screen.', deliverables: '2 Reels', budget: 38000, advance_amount: 12000, start_date: day(ahead(5 * D)), due_date: day(ahead(24 * D)), note: 'The band ships tomorrow and is yours to keep.', created_at: ago(38 * M) },
    { collab_request_id: requests[6], conversation_id: conv.nagma, proposed_by: C.nagma.id, status: 'pending', title: 'Study night with the desk lamp', description: 'Two dance Reels and three Stories around one study night.', deliverables: '2 Reels, 3 Stories', budget: 25000, advance_amount: 8000, start_date: day(ahead(4 * D)), due_date: day(ahead(18 * D)), note: 'I am free to shoot this weekend.', created_at: ago(2 * H) },
  ]);

  // ── Give the projects from seed-project-steps.mjs a chat to open ──
  const mark = `seed-project-steps:${email.toLowerCase()}`;
  for (const k of keys) {
    const { error } = await db.from('campaign_projects').update({ conversation_id: conv[k] }).eq('proposal_note', mark).eq('counterparty_user_id', C[k].id);
    if (error) throw new Error(`campaign_projects: ${error.message}`);
  }
  const { data: projects } = await db.from('campaign_projects').select('id, title, current_stage, counterparty_user_id').eq('proposal_note', mark);
  const at = (stage) => projects?.find((p) => p.current_stage === stage);

  const note = (type, title, body, link, ms, read) => ({ user_id: me.id, type, title, body, link, created_at: ago(ms), read_at: read ? ago(ms / 2) : null });
  const draft = at('sent_for_review'), plan = at('content_confirmation');
  await add('notifications', [
    note('project_stage', 'New terms to review', 'Nagma Mirajkar sent terms for “Study night with the desk lamp”.', `/dashboard/messages?conv=${conv.nagma}`, 2 * H),
    note('collab_request', 'New application', 'Nisha Anand applied to “Smart desk lamp: study night”.', '/dashboard/campaigns', 4 * H),
    ...(draft ? [note('project_stage', `“${draft.title}”: draft ready`, 'The creator sent a draft. Check it and approve, or ask for a change.', `/dashboard/projects/${draft.id}`, 6 * H)] : []),
    ...(plan ? [note('project_stage', `“${plan.title}”: plan ready`, 'The creator shared the plan. Approve it so the shoot can start.', `/dashboard/projects/${plan.id}`, 9 * H, true)] : []),
    note('collab_accepted', 'Your collaboration request was accepted', 'Arjun Menon accepted “Morning workout with the fitness band”.', `/dashboard/messages?conv=${conv.arjun}`, 26 * H, true),
  ]);

  const ids = Object.values(C).map((c) => c.id);
  const views = [];
  for (let d = 0; d < 60; d++) ids.forEach((id, i) => { if ((d * 5 + i * 3) % (d < 30 ? 4 : 7) === 0) views.push({ business_user_id: me.id, viewer_user_id: id, viewed_at: ago(d * D + H), viewed_on: day(ago(d * D + H)) }); });
  await add('business_profile_views', views);

  const done = at('project_completed');
  if (done) await add('reviews', [{ project_id: done.id, from_user_id: done.counterparty_user_id, to_user_id: me.id, rating: 5, comment: 'Clear brief, quick answers and paid on time.', quality_score: 5, communication_score: 5, timeliness_score: 5, professionalism_score: 5, created_at: ago(20 * H) }]);
  for (const m of made) console.log(String(m.ids.length).padStart(4), m.table);
}

async function main() {
  const { data: me } = await db.from('profiles').select('id, name, role').ilike('email', email).maybeSingle();
  if (me?.role !== 'business_owner') throw new Error('No brand with that email on dev.');
  STATE = new URL(`./state/seed-brand-demo-${me.id}.json`, import.meta.url);
  await (args.includes('--clean') ? clean() : seed(me));
}
main().catch((e) => { console.error(e.message, '\nUndo what was written with --clean.'); process.exit(1); });
