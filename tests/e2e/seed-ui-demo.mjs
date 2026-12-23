#!/usr/bin/env node
/**
 * Give one creator on DEV a busy account, so every screen can be looked at with
 * something in it: campaigns, requests, a proposal, chats, projects at each kind
 * of stage, payments, reviews, notifications and profile traffic.
 *
 * The other side is always an audit persona (audit.biz.*), never a real person.
 * Nothing here calls the app's API, so no email or push is sent. Chat messages
 * go to Stream BEFORE the conversation has participants in Postgres: the webhook
 * ignores senders who are not participants, so it neither notifies nor writes a
 * second copy.
 *
 * Every row's id is kept in state/seed-ui-demo-<name>.json; --clean deletes those ids
 * and nothing else. The creator's own profile is never edited.
 *
 *   node --env-file=apps/web/.env.local tests/e2e/seed-ui-demo.mjs --email <creator email>
 *   node --env-file=apps/web/.env.local tests/e2e/seed-ui-demo.mjs --clean
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { StreamChat } from 'stream-chat';

const DEV_REF = 'jaajosocopoicmqcffuu';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
if (!url.includes(DEV_REF)) {
  console.error('This script only runs against the dev project. Refusing.');
  process.exit(1);
}
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stream = StreamChat.getInstance(process.env.STREAM_API_KEY, process.env.STREAM_API_SECRET);

const args = process.argv.slice(2);
/** `--name x` keeps a second seeded account apart from the first. */
const NAME = args.includes('--name') ? args[args.indexOf('--name') + 1].replace(/\W/g, '') : 'default';
const STATE = new URL(`./state/seed-ui-demo-${NAME}.json`, import.meta.url);
const H = 3_600_000, D = 24 * H;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const ahead = (ms) => new Date(Date.now() + ms).toISOString();
const day = (iso) => iso.slice(0, 10);

/** Order matters for --clean: children first. */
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
    if (table === 'stream') {
      await stream.deleteChannels(ids.map((id) => `messaging:conv_${id}`), { hard_delete: true });
    } else {
      const { error } = await db.from(table).delete().in(key, ids);
      if (error) throw new Error(`${table}: ${error.message}`);
    }
    console.log(`removed ${ids.length} ${table}`);
  }
  fs.unlinkSync(STATE);
}

const FULL = ['collaboration_started', 'project_discussion', 'advance_payment', 'content_planning', 'content_confirmation',
  'shooting_in_progress', 'editing_in_progress', 'sent_for_review', 'revisions', 'final_approval', 'final_payment', 'project_completed'];

/** Every earlier stage signed by both sides, the way record_stage_signoff leaves it. */
function progress(stage, brand, me, startedMs, creatorSigned) {
  const upto = FULL.indexOf(stage);
  const out = {};
  FULL.slice(0, upto).forEach((s, i) => {
    if (s === 'revisions') return;
    const at = ago(startedMs - (startedMs / (upto + 1)) * (i + 1));
    out[s] = { status: 'completed', started_at: at, completed_at: at, owner_signoff_at: at, owner_signoff_by: brand, creator_signoff_at: at, creator_signoff_by: me };
  });
  out[stage] = { status: 'current', started_at: ago(startedMs / (upto + 1)), ...(creatorSigned ? { creator_signoff_at: ago(5 * H), creator_signoff_by: me } : {}) };
  return out;
}

async function seed(email) {
  if (fs.existsSync(STATE)) throw new Error('Already seeded. Run --clean first.');
  const { data: me } = await db.from('profiles').select('id, name, role').ilike('email', email).maybeSingle();
  if (!me || me.role !== 'influencer') throw new Error('No creator with that email on dev.');
  const { data: personas } = await db.from('profiles').select('id, name, email').like('email', 'audit.biz.%@influnet-audit.test');
  const B = Object.fromEntries(personas.map((p) => [p.email.split('.')[2].split('@')[0], p]));

  const campaign = (b, title, description, deliverables, categories, platforms, lo, hi, left, posted) => ({
    business_user_id: B[b].id, title, description, deliverables, categories, platforms, budget_min: lo, budget_max: hi, currency: 'INR',
    status: 'live', published_at: ago(posted * D), created_at: ago(posted * D), expires_at: ahead(left * D), applications_close_at: ahead(left * D),
    starts_on: day(ahead((left + 3) * D)), delivery_by: day(ahead((left + 24) * D)), follower_min: 5000,
  });
  const campaigns = await add('campaigns', [
    campaign('plum', 'Vitamin C serum: 30-day glow diary', 'Use our Vitamin C serum for 30 days and show the change honestly. We want your real routine, in your own words and your own light.', '2 Reels, 3 Stories, 1 carousel at the end', ['beauty', 'lifestyle'], ['instagram'], 18000, 28000, 5, 2),
    campaign('boat', 'Commute test: noise-cancelling buds', 'Wear the buds on your daily commute for a week and tell people what they block out and what they do not. No studio shots.', '1 YouTube video (4 to 6 min), 1 Short', ['tech'], ['youtube', 'instagram'], 25000, 40000, 12, 1),
    campaign('mamaearth', 'Onion hair oil, Sunday oiling ritual', 'Film a slow Sunday oiling routine with a family member. Warm and unhurried. Tamil or English is fine.', '1 Reel, 2 Stories', ['beauty'], ['instagram'], 12000, 18000, 3, 6),
    campaign('wakefit', 'Small-room makeover in one weekend', 'Turn a small bedroom around in a weekend with a Wakefit mattress and bed frame. Before and after are the story.', '1 Reel, 1 YouTube Short, 6 photos', ['lifestyle'], ['instagram', 'youtube'], 30000, 45000, 18, 3),
    campaign('sugar', 'One lipstick, five outfits', 'Style one matte shade five ways, from college to a wedding. Quick cuts, clear shade name on screen.', '1 Reel, 4 Stories', ['fashion', 'beauty'], ['instagram'], 15000, 22000, 9, 4),
    campaign('boat', 'Gym playlist: 6 am edition', 'Take the new sports band to your morning workout and share the five songs that get you through it.', '1 Reel', ['fitness'], ['instagram'], 10000, null, 21, 5),
  ]);
  await add('campaign_applications', [
    { campaign_id: campaigns[1], creator_user_id: me.id, pitch: 'I take the Chennai metro every day and already review gear. I can show the noise difference with a phone recording on the platform.', proposed_rate: 32000, status: 'shortlisted', created_at: ago(20 * H) },
    { campaign_id: campaigns[4], creator_user_id: me.id, pitch: 'Five looks shot in one afternoon with fast transitions. Happy to send a rough cut first.', proposed_rate: 18000, status: 'applied', created_at: ago(2 * D) },
  ]);

  const request = (b, message, budget, status, msAgo) => ({ from_user_id: B[b].id, to_user_id: me.id, message, budget, status, created_at: ago(msAgo), updated_at: ago(msAgo) });
  const requests = await add('collab_requests', [
    request('sugar', 'Festive lipstick launch\n\nHi! We loved your negotiation reels. We have a festive lipstick launch in January and would like two Reels from you.', 22000, 'pending', 3 * H),
    request('wakefit', 'Sleep week series\n\nWe are looking for creators in Chennai for a sleep-week series. Would you be open to a call this week?', 35000, 'pending', 26 * H),
    request('mamaearth', 'Summer sunscreen reel\n\nWould you try our new sunscreen for a summer campaign? One Reel and three Stories.', 14000, 'pending', 3 * D),
    request('boat', 'Pongal travel vlog\n\nCan we work together on a Pongal travel vlog with our new speaker?', 28000, 'accepted', 2 * D),
    request('plum', 'Vitamin C serum launch\n\nWe would like you for our serum launch.', 24000, 'accepted', 24 * D),
    request('mamaearth', 'Hair oil ritual series\n\nTwo Reels on your weekly hair oil ritual.', 16000, 'accepted', 16 * D),
    request('wakefit', 'Mattress unboxing\n\nMattress unboxing with an honest first night.', 30000, 'accepted', 40 * D),
    request('sugar', 'Diwali party looks\n\nThree party looks for our Diwali range.', 20000, 'accepted', 75 * D),
    request('boat', 'Earbuds launch film\n\nA short film for launch day.', 26000, 'accepted', 110 * D),
    request('wakefit', 'Ergo chair desk setup\n\nShow your desk before and after the chair.', 9000, 'declined', 50 * D),
  ]);

  // Chats. [brand, minutes-apart script]. true = the brand is speaking.
  const chats = {
    boat: [[true, 'Hey! Thanks for accepting. We are planning a Pongal travel vlog.'], [false, 'Sounds fun. How many locations are you thinking?'], [true, 'Two. Madurai and Rameswaram, over three days.'], [false, 'Works for me. Can travel be covered separately from the fee?'], [true, 'Yes, travel and stay are on us. Sending the terms now.']],
    plum: [[true, 'The advance is ready on our side. Can you confirm once it reaches you?'], [false, 'Will check and confirm today.'], [true, 'Perfect. The serum kit ships tomorrow.'], [true, 'Also, can we lock Friday for the shoot?']],
    mamaearth: [[false, 'First cut is up in the project. Let me know what you think.'], [true, 'Watching it with the team now.'], [true, 'We love the opening. Checking the product shot with brand.'], [false, 'Great, no rush.']],
    wakefit: [[true, 'The unboxing crossed 80k views!'], [false, 'That is amazing. Thank you for the freedom on the script.'], [true, 'Let us do another one soon.']],
  };
  const conv = {};
  await stream.upsertUsers([{ id: me.id, name: me.name }, ...Object.keys(chats).map((b) => ({ id: B[b].id, name: B[b].name }))]);
  const lastAt = { boat: 40 * 60_000, plum: 2 * H, mamaearth: 9 * H, wakefit: 4 * D };
  for (const b of Object.keys(chats)) conv[b] = randomUUID();
  made.push({ table: 'stream', ids: Object.values(conv) }); save();
  for (const [b, lines] of Object.entries(chats)) {
    const ch = stream.channel('messaging', `conv_${conv[b]}`, { members: [me.id, B[b].id], created_by_id: B[b].id });
    await ch.create();
    for (const [theirs, text] of lines) await ch.sendMessage({ text, user_id: theirs ? B[b].id : me.id }, { skip_push: true });
  }
  await new Promise((r) => setTimeout(r, 12_000)); // let the webhook see "not a participant"
  await add('conversations', Object.entries(conv).map(([b, id]) => ({ id, created_at: ago(20 * D), updated_at: ago(lastAt[b]) })));
  await add('messages', Object.entries(chats).flatMap(([b, lines]) => lines.map(([theirs, body], i) => ({
    conversation_id: conv[b], sender_user_id: theirs ? B[b].id : me.id, body, created_at: ago(lastAt[b] + (lines.length - 1 - i) * 11 * 60_000),
  }))));
  const { error: pe } = await db.from('conversation_participants').insert(Object.entries(conv).flatMap(([b, id]) => [
    { conversation_id: id, user_id: me.id }, { conversation_id: id, user_id: B[b].id }]));
  if (pe) throw new Error(`conversation_participants: ${pe.message}`);
  made.push({ table: 'conversation_participants', key: 'conversation_id', ids: Object.values(conv) }); save();

  await add('project_proposals', [{
    collab_request_id: requests[3], conversation_id: conv.boat, proposed_by: B.boat.id, status: 'pending', title: 'Pongal travel vlog with boAt speaker',
    description: 'A three-day travel vlog through Madurai and Rameswaram with the speaker used naturally along the way.',
    deliverables: '1 YouTube vlog (8 to 10 min), 2 Reels, 4 Stories', budget: 28000, advance_amount: 8000, start_date: day(ahead(9 * D)), due_date: day(ahead(30 * D)),
    note: 'Travel and stay are booked by us and are not part of the fee.', created_at: ago(35 * 60_000),
  }]);

  const project = (b, r, title, description, deliverables, budget, stage, idle, age, due, signed, done) => ({
    owner_user_id: B[b].id, counterparty_user_id: me.id, collab_request_id: requests[r], conversation_id: done ? null : conv[b] ?? null, title, description, deliverables, budget,
    advance_amount: Math.round(budget * 0.3), status: done ? 'completed' : 'active', current_stage: stage, stage_progress: progress(stage, B[b].id, me.id, age, signed),
    owner_confirmed_complete: !!done, counterparty_confirmed_complete: !!done, completed_at: done ? ago(idle) : null, accepted_at: ago(age),
    start_date: day(ago(age)), due_date: due ? day(ahead(due)) : null, created_by_user_id: B[b].id, created_at: ago(age), updated_at: ago(idle),
  });
  const projects = await add('campaign_projects', [
    project('plum', 4, 'Vitamin C serum launch', 'Launch week content for the new Vitamin C serum.', '2 Reels, 3 Stories', 24000, 'advance_payment', 2 * H, 12 * D, 2 * D, false),
    project('mamaearth', 5, 'Sunday hair oil ritual', 'A slow Sunday oiling routine, filmed at home.', '2 Reels', 16000, 'sent_for_review', 9 * H, 14 * D, 6 * D, true),
    project('sugar', 7, 'Travel looks in one palette', 'Three travel looks using a single eye palette.', '1 Reel, 1 carousel', 20000, 'content_planning', 5 * D, 9 * D, 16 * D, false),
    project('wakefit', 6, 'Honest first night: mattress unboxing', 'Unboxing plus an honest first night review.', '1 YouTube video', 30000, 'project_completed', 4 * D, 38 * D, null, true, true),
    project('sugar', 7, 'Diwali party makeup', 'Two festive looks under ten minutes.', '2 Reels', 20000, 'project_completed', 39 * D, 72 * D, null, true, true),
    project('boat', 8, 'Earbuds launch film', 'Launch film for the new earbuds.', '1 Reel, 1 Short', 26000, 'project_completed', 70 * D, 105 * D, null, true, true),
    project('plum', 4, 'Green tea face wash routine', 'Morning routine with the face wash.', '1 Reel', 12000, 'project_completed', 98 * D, 125 * D, null, true, true),
  ]);
  const pay = (i, b, rupees, stage_key, status, ms) => ({ project_id: projects[i], stage_key, amount: rupees * 100, currency: 'INR', status, payer_id: B[b].id, created_at: ago(ms), paid_at: status === 'paid' ? ago(ms) : null });
  await add('project_payments', [
    pay(0, 'plum', 7200, 'advance_payment', 'created', 3 * H), pay(1, 'mamaearth', 4800, 'advance_payment', 'paid', 11 * D),
    pay(3, 'wakefit', 30000, 'final_payment', 'paid', 4 * D), pay(4, 'sugar', 20000, 'final_payment', 'paid', 39 * D),
    pay(5, 'boat', 26000, 'final_payment', 'paid', 70 * D), pay(6, 'plum', 12000, 'final_payment', 'paid', 98 * D),
  ]);
  await add('project_stage_entries', [
    { project_id: projects[1], stage_key: 'content_planning', author_user_id: me.id, body: 'Concept: my grandmother oils my hair on the terrace while she tells an old story. No voice-over, only her voice.', created_at: ago(10 * D) },
    { project_id: projects[1], stage_key: 'sent_for_review', author_user_id: me.id, body: 'First cut, 42 seconds. The bottle appears at 0:09 and 0:31.', created_at: ago(9 * H) },
    { project_id: projects[0], stage_key: 'project_discussion', author_user_id: B.plum.id, body: 'Please mention that the bottle is made from recycled plastic.', created_at: ago(4 * D) },
  ]);
  const review = (i, b, rating, comment, ms) => ({ project_id: projects[i], from_user_id: B[b].id, to_user_id: me.id, rating, comment, quality_score: rating, communication_score: 5, timeliness_score: rating, professionalism_score: 5, created_at: ago(ms) });
  await add('reviews', [
    review(3, 'wakefit', 5, 'Clear, on time and honest on camera. The video did better than our own ads.', 3 * D),
    review(4, 'sugar', 4, 'Lovely looks and quick replies. One reshoot, handled well.', 38 * D),
    review(5, 'boat', 5, 'Understood the brief in one call.', 69 * D),
  ]);

  const note = (type, title, body, link, ms, read) => ({ user_id: me.id, type, title, body, link, created_at: ago(ms), read_at: read ? ago(ms / 2) : null });
  await add('notifications', [
    note('project_stage', 'New terms to review', 'boAt Lifestyle sent terms for Pongal travel vlog.', '/dashboard/requests', 35 * 60_000),
    note('message', 'Plum Goodness', 'Also, can we lock Friday for the shoot?', `/dashboard/messages?conversation=${conv.plum}`, 2 * H),
    note('collab_request', 'New collaboration request', 'SUGAR Cosmetics wants to work with you. Budget ₹22,000.', '/dashboard/requests', 3 * H),
    note('profile_view', 'Brands are looking at you', '5 brands opened your profile this week.', '/dashboard/profile', 22 * H, true),
    note('collab_request', 'New collaboration request', 'Wakefit Innovations wants to work with you. Budget ₹35,000.', '/dashboard/requests', 26 * H, true),
    note('project_stage', 'Payment received', 'Wakefit Innovations paid ₹30,000 for the mattress unboxing.', `/dashboard/projects/${projects[3]}`, 4 * D, true),
  ]);

  const ids = Object.values(B).map((b) => b.id);
  const views = [];
  for (let d = 0; d < 60; d++) ids.forEach((id, i) => { if ((d * 7 + i * 3) % (d < 30 ? 3 : 5) === 0) views.push({ influencer_user_id: me.id, viewer_user_id: id, viewed_at: ago(d * D + H), viewed_on: day(ago(d * D + H)) }); });
  await add('profile_views', views);
  await add('creator_profile_views', ids.map((id, i) => ({ creator_id: me.id, business_id: id, view_count: 3 + i, first_viewed_at: ago(50 * D), last_viewed_at: ago((i + 1) * 7 * H) })));
  const clicks = [];
  for (let d = 0; d < 30; d++) for (const [type, n] of [['instagram', 4], ['youtube', 2], ['website', d % 2]]) for (let k = 0; k < n; k++) clicks.push({ influencer_user_id: me.id, link_type: type, viewer_key: `anon:demo-${k}-${d}`, clicked_at: ago(d * D + H), clicked_on: day(ago(d * D + H)) });
  await add('profile_link_clicks', clicks);

  for (const m of made) console.log(String(m.ids.length).padStart(4), m.table);
}

const run = args.includes('--clean') ? clean() : seed(args[args.indexOf('--email') + 1]);
run.catch((e) => { console.error(e.message, '\nUndo what was written with --clean.'); process.exit(1); });
