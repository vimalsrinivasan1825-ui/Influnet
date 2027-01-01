/**
 * Every word and picture of the first collab that the team can change from
 * Admin > First collab > Screens (migration 290).
 *
 * The words below are built into the app and always work, offline included. The
 * server sends only what was changed, inside the answer the screens already ask for
 * (`terms.copy`), so an edit costs no extra request and no app update. A changed text
 * that this version of the app cannot fill in falls back to the one here.
 *
 * {goal} and the other names in COLLAB_VARS are filled in for each creator. Goals,
 * days, the reward and prices are decided by the server and are never typed here.
 */
import type { FirstCollab, FirstCollabTerms } from './first-collab';

export const COLLAB_SCREENS = [
  { key: 'request', title: 'The request', note: 'The first thing a creator sees' },
  { key: 'later', title: 'Not now', note: 'When they put it off' },
  { key: 'plan', title: 'Pick an idea', note: 'After they say yes' },
  { key: 'post', title: 'Post the reel', note: 'From the plan to the link' },
  { key: 'count', title: 'Reading the reel', note: 'From the link until Pro starts' },
  { key: 'won', title: 'They have Pro', note: 'While the reel stays up' },
  { key: 'missed', title: 'Reel removed', note: 'Pro was taken back' },
  { key: 'chat', title: 'Guided chat', note: 'What Influnet says at each step' },
  { key: 'answers', title: 'Questions and answers', note: 'What they can tap in the chat' },
  { key: 'card', title: 'Card in the app', note: 'On Home, Requests and Projects' },
  { key: 'locked', title: 'Not open yet', note: 'Before they qualify' },
] as const;
export type CollabScreenKey = (typeof COLLAB_SCREENS)[number]['key'];

/** What the names in braces stand for, as the team reads it. */
export const COLLAB_VARS = {
  goal: 'their goal in views', views: 'views so far', followers: 'their followers', min_followers: 'followers needed',
  reward: 'how long Pro is free', grace: 'how long they have to put the reel back', back_by: 'the last day to put it back', post_days: 'days to post in', day: 'the day they post', idea: 'the idea they picked', price: 'the normal price of Pro',
} as const;
export type CollabVar = keyof typeof COLLAB_VARS;

export interface CollabTextDef {
  screen: CollabScreenKey;
  label: string;
  text: string;
  max: number;
  /** Must stay in the text: the reel check looks for it, or the law asks for it. */
  keep?: string;
}
const title = (screen: CollabScreenKey, label: string, text: string): CollabTextDef => ({ screen, label, text, max: 60 });
const body = (screen: CollabScreenKey, label: string, text: string, keep?: string): CollabTextDef => ({ screen, label, text, max: 260, ...(keep ? { keep } : {}) });
const button = (screen: CollabScreenKey, label: string, text: string): CollabTextDef => ({ screen, label, text, max: 28 });
const ask = (text: string): CollabTextDef => ({ screen: 'answers', label: 'Question', text, max: 60 });
const answer = (text: string, label = 'Answer', keep?: string): CollabTextDef => ({ screen: 'answers', label, text, max: 300, ...(keep ? { keep } : {}) });

export const COLLAB_TEXT = {
  // The request
  offer_title: title('request', 'Title', 'Influnet wants to collab with you'),
  offer_sub: body('request', 'Under the title', 'You have {followers} followers. This is your first request, and it is from us.'),
  offer_sub_picked: body('request', 'Under the title, when our team picked them', 'This is your first request, and it is from us.'),
  reward_label: title('request', 'Reward card, small line', 'What you get'),
  reward_title: title('request', 'Reward card, title', 'Influnet Pro, free for {reward}'),
  reward_price: title('request', 'Reward card, crossed out (not in the store apps)', '{price}'),
  reward_body: body('request', 'Reward card, before they start', 'Post your reel, send us the link, and Pro is yours. No card needed.'),
  reward_started: body('request', 'Reward card, once they started', 'You have started. Pro begins as soon as your reel is up and checked.'),
  do_title: title('request', 'What to do, title', 'What you will do'),
  do_body: body('request', 'What to do', 'Post a reel of 20 seconds or more that shows Influnet. Tag @influnet and start the caption with #ad. Three ideas are ready for you.', '#ad'),
  do_goal: body('request', 'The view goal', 'There is also a goal of {goal} views. It is a challenge, and you get Pro either way.'),
  keep_title: title('request', 'The rule about the reel, title', 'Keep your reel up'),
  keep_body: body('request', 'The rule about the reel', 'We check every day that your reel is still there. If you remove it, your free Pro ends.'),
  offer_yes: button('request', 'Main button', 'Yes, let’s do it'),
  offer_ask: button('request', 'Second button', 'Ask first'),
  offer_later: button('request', 'Third button', 'Not now'),
  step_yes: title('request', 'Step 1', 'Say yes'),
  step_plan: title('request', 'Step 2', 'Pick your idea and day'),
  step_post: title('request', 'Step 3', 'Post your reel'),
  step_reward: title('request', 'Step 4', 'Pro free for {reward}'),
  step_views: title('request', 'Step 5', 'Try to reach {goal} views'),
  help_line: body('request', 'Help line at the bottom', 'Something not working? Write to Influnet Support.'),

  // Not now
  later_title: title('later', 'Title', 'What is holding you back?'),
  later_busy: title('later', 'Reason 1', 'I am busy right now'),
  later_paid: title('later', 'Reason 2', 'I only do paid collabs'),
  later_fit: title('later', 'Reason 3', 'It does not fit my page'),
  later_unsure: title('later', 'Reason 4', 'I am not sure how it works'),
  later_saved: title('later', 'After they answer, title', 'It stays open for you'),
  later_saved_body: body('later', 'After they answer', 'We will remind you tomorrow. Questions? The chat has the answers.'),

  // Pick an idea
  plan_title: title('plan', 'Title', 'Plan your reel'),
  plan_title_again: title('plan', 'Title on the second try', 'Your second try'),
  plan_sub: body('plan', 'Under the title', 'Two choices and you are set.'),
  plan_ideas: title('plan', 'Above the ideas', 'Pick a reel idea'),
  idea_projects: title('plan', 'Idea 1', 'How I keep every brand deal in one place'),
  idea_projects_body: body('plan', 'Idea 1, what to show', 'Show your projects, chat and payments'),
  idea_profile: title('plan', 'Idea 2', 'My creator page in 20 seconds'),
  idea_profile_body: body('plan', 'Idea 2, what to show', 'Open your Influnet link and scroll it'),
  idea_day: title('plan', 'Idea 3', 'A day in my life as a creator'),
  idea_day_body: body('plan', 'Idea 3, what to show', 'Work in Influnet for one short moment'),
  plan_when: title('plan', 'Above the days', 'When will you post it?'),

  // Post the reel
  post_title: title('post', 'Title before the day', 'You post on {day}'),
  post_title_today: title('post', 'Title on the day', 'Today is reel day'),
  post_title_late: title('post', 'Title after the day', 'Is your reel up?'),
  link_title: title('post', 'Above the link', 'Posted it? Paste the link'),
  musts_title: title('post', 'Above the list', 'What your reel needs'),
  must_show: body('post', 'Must 1', 'Influnet shown on screen'),
  must_tag: body('post', 'Must 2', '@influnet tagged', '@influnet'),
  must_ad: body('post', 'Must 3', '#ad at the start of the caption', '#ad'),

  // Reading the reel
  count_title: title('count', 'Title', 'We are reading your reel'),
  count_sub: body('count', 'Under the title', 'It usually takes a minute. Then Pro is yours for {reward}.'),
  fix_title: title('count', 'Title when something is missing', 'One more thing to fix'),
  fix_sub: body('count', 'Under it', 'Fix it in Instagram, then tap check again. Pro starts right after.'),
  lost_title: title('count', 'Title when we cannot see the reel', 'We cannot see your reel'),
  lost_sub: body('count', 'Under it', 'Is the link right, is the reel posted, and is your account public?'),

  // They have Pro
  won_title: title('won', 'Title', 'Pro is yours'),
  won_sub: body('won', 'Under the title', 'Thank you for your reel. Pro is free for {reward}.'),
  won_body: body('won', 'What now', 'Apply to as many campaigns as you like.'),
  won_button: button('won', 'Button', 'See campaigns'),
  views_title: title('won', 'View goal, title', 'Can you reach {goal} views?'),
  views_body: body('won', 'View goal', 'A challenge for you. Pro stays either way. Send a screenshot of your views whenever they grow.'),
  goal_title: title('won', 'View goal reached, title', 'You reached your goal'),
  goal_body: body('won', 'View goal reached', '{views} views on your Influnet reel. Well done.'),
  gone_title: title('won', 'Reel missing, title', 'Your reel is missing'),
  gone_sub: body('won', 'Reel missing', 'Put it back by {back_by}, or your free Pro ends.'),
  gone_body: body('won', 'Reel missing, what to do', 'Archived or deleted it? Instagram lets you restore it. Made your account private? Make it public again.'),
  gone_button: button('won', 'Reel missing, button', 'It is back, check now'),

  // Reel removed
  missed_title: title('missed', 'Title', 'Your free Pro has ended'),
  missed_sub: body('missed', 'Under the title', 'Your Influnet reel was taken down.'),
  missed_body: body('missed', 'How to get it back', 'Put the same reel back and your Pro returns for the time that is left. Or post a new one.'),
  missed_body_last: body('missed', 'After the second reel', 'Put the same reel back and your Pro returns for the time that is left.'),
  missed_button: button('missed', 'Button', 'Post a new reel'),

  // The guided chat
  chat_hello: body('chat', 'First message, after "Hi name,"', 'and welcome. This is your first collab, so we will take you through it one step at a time.'),
  chat_deal: body('chat', 'Second message', 'You post one reel about Influnet and keep it up. In return you get Pro free for {reward}.'),
  chat_accept: body('chat', 'After they say yes', 'Great, your first collab has started. Pick a reel idea and the day you will post.'),
  chat_later: body('chat', 'After Not now', 'No problem, it stays open for you. We will remind you.'),
  chat_plan: body('chat', 'After they plan', 'Nice pick. Show Influnet on screen, tag @influnet and start the caption with #ad. Send us the link once it is up.', '#ad'),
  chat_link: body('chat', 'After they send the link', 'Got it. We are reading your reel now, and Pro starts as soon as everything is right.'),
  chat_fix: body('chat', 'When something is missing', 'Almost there. One thing on your reel has to be fixed. Open your collab to see what.'),
  chat_won: body('chat', 'When Pro starts', 'Your reel is up and Pro is yours for {reward}. Keep the reel up: we check every day, and if it is removed, your free Pro ends.'),
  chat_views: body('chat', 'After they send views', 'Thank you, we saved it. Your goal is {goal} views, and Pro stays either way.'),
  chat_goal: body('chat', 'When they reach the view goal', 'You reached your goal of {goal} views. Well done.'),
  chat_gone: body('chat', 'When the reel is missing', 'We cannot find your reel any more. Put it back within {grace}, or your free Pro ends.'),
  chat_back: body('chat', 'When the reel is back', 'Your reel is back. Thank you.'),
  chat_missed: body('chat', 'When Pro is taken back', 'Your reel was taken down, so your free Pro has ended. Put it back and Pro returns for the time that is left.'),
  chat_retry: body('chat', 'After Post a new reel', 'Good. Pick an idea and a day for your new reel.'),

  // Questions and answers
  q_what: ask('What do I have to do?'), a_what: answer('Post one reel about Influnet on your Instagram, 20 seconds or longer. You get three ideas to pick from.'),
  q_get: ask('What do I get?'), a_get: answer('Influnet Pro free for {reward}, as soon as your reel is up and checked. It stays yours while the reel stays up.'),
  q_money: ask('Is there money for this one?'), a_money: answer('Not for this one. The reward is Pro. When you work with a brand on Influnet, they pay you in the project.'),
  q_why: ask('Why did I get this?'), a_why: answer('Your Instagram is verified and has {followers} followers. Every verified creator with {min_followers} or more gets this once.'),
  a_why_picked: answer('Our team picked you for it.', 'Answer when our team picked them'),
  q_goal: ask('What is the view goal for?'), a_goal: answer('It is a challenge. Yours is {goal} views, set by your follower count. You keep Pro even if you do not reach it.'),
  q_no: ask('What if now is not a good time?'), a_no: answer('Tap Not now and we will remind you later. It stays open for you.'),
  q_charge: ask('Will I be charged after it ends?'), a_charge: answer('No. You go back to Free when it ends, unless you choose to pay.'),
  q_must: ask('What must be in it?'), a_must: answer('Show Influnet on screen, tag @influnet, and start your caption with #ad.', 'Answer', '#ad'),
  q_ad: ask('Why do I write #ad?'), a_ad: answer('You get something in return, so advertising rules in India ask for a clear label. Brands will ask you for it too.'),
  q_own: ask('Can I use my own idea?'), a_own: answer('Yes. Pick any idea to continue, then film it your way. Only the three musts matter.'),
  q_language: ask('Which language?'), a_language: answer('Any language you usually post in.'),
  q_review: ask('Do you check it before I post?'), a_review: answer('Not this time. Brands usually review a draft before you post, so expect that step in your next collab.'),
  q_day: ask('Can I change my posting day?'), a_day: answer('Yes, any time before you post. Try to post within {post_days} days of accepting.'),
  q_story: ask('Do posts or stories count?'), a_story: answer('No, only the reel. Sharing it to your story is a good way to get more views.'),
  q_boost: ask('Can I boost it with ads?'), a_boost: answer('Please do not. Only normal views count.'),
  q_count: ask('How are views counted?'), a_count: answer('By the number Instagram shows on your reel. Send a screenshot of your reel insights whenever it grows.'),
  q_miss: ask('What if I miss the goal?'), a_miss: answer('Nothing happens. The goal is a challenge, and Pro stays yours while your reel is up.'),
  q_start: ask('When does Pro start?'), a_start: answer('As soon as we have read your reel, usually within a minute of sending the link.'),
  q_paying: ask('I already pay for Pro'), a_paying: answer('Your free time is added after the time you have already paid for.'),
  q_delete: ask('Can I delete the reel later?'), a_delete: answer('Please keep it up while you have your free Pro. We check every day. If it is gone, we tell you, and you have {grace} to put it back before Pro ends.'),
  q_back: ask('What if it was removed by mistake?'), a_back: answer('Put it back. Instagram keeps deleted reels for 30 days. Your Pro returns for the time that is left.'),
  q_problem: ask('Something is not working'), a_problem: answer('Write to Influnet Support and tell us what happened. Tap Get help below to open it.'),

  // The card on Home, Requests and Projects
  card_offered: title('card', 'New request', 'Influnet wants to collab'), card_offered_body: body('card', 'New request, line', 'One reel from you, Pro free for {reward}.'), card_offered_button: button('card', 'New request, button', 'See the request'),
  card_accepted: title('card', 'Said yes', 'Pick your reel idea'), card_accepted_body: body('card', 'Said yes, line', 'Three ideas are ready for you.'), card_accepted_button: button('card', 'Said yes, button', 'Pick an idea'),
  card_planned: title('card', 'Planned', 'Your Influnet reel'), card_today: title('card', 'Reel day', 'Today is reel day'), card_late: title('card', 'After the day', 'Time to post your reel'),
  card_post_body: body('card', 'Reel day, line', 'Posted it? Send us the link.'),
  card_counting: title('card', 'Reading the reel', 'We are reading your reel'), card_counting_body: body('card', 'Reading the reel, line', 'Then Pro is yours for {reward}.'),
  card_fix: title('card', 'Something to fix', 'Fix one thing on your reel'), card_fix_body: body('card', 'Something to fix, line', 'Then Pro is yours for {reward}.'),
  card_won: title('card', 'Has Pro', 'Pro is yours for {reward}'), card_won_body: body('card', 'Has Pro, line', 'Keep your reel up. Next goal: {goal} views.'),
  card_gone: title('card', 'Reel missing', 'Your reel is missing'), card_gone_body: body('card', 'Reel missing, line', 'Put it back by {back_by} to keep Pro.'),
  card_missed: title('card', 'Reel removed', 'Your free Pro has ended'), card_missed_body: body('card', 'Reel removed, line', 'Put your reel back and it returns.'),

  // Before they qualify
  locked_title: title('locked', 'Title', 'Your first collab'),
  locked_verify: body('locked', 'Instagram not verified', 'Verify your Instagram first. With {min_followers} followers or more, Influnet sends you a request.'),
  locked_followers: body('locked', 'Too few followers', 'It opens when your Instagram reaches {min_followers} followers. You have {followers} now.'),
  locked_wait: body('locked', 'On its way', 'You are in. Your request is on its way, we will let you know when it is here.'),
} as const satisfies Record<string, CollabTextDef>;
export type CollabTextKey = keyof typeof COLLAB_TEXT;
export const COLLAB_TEXT_KEYS = Object.keys(COLLAB_TEXT) as CollabTextKey[];

/** The picture at the top, by step. */
export const COLLAB_ART = {
  offered: { screen: 'request', label: 'Picture on the request' },
  accepted: { screen: 'plan', label: 'Picture while they plan' },
  planned: { screen: 'post', label: 'Picture on reel day' },
  counting: { screen: 'count', label: 'Picture while we read it' },
  won: { screen: 'won', label: 'Picture when they have Pro' },
  missed: { screen: 'missed', label: 'Picture when the reel is gone' },
} as const satisfies Record<string, { screen: CollabScreenKey; label: string }>;
export type CollabArtKey = keyof typeof COLLAB_ART;

/** Only what differs from the built-in words and pictures. */
export interface CollabCopy {
  text: Partial<Record<CollabTextKey, string>>;
  art: Partial<Record<CollabArtKey, string>>;
}

// ── How numbers and days are said ─────────────────────────────────

export const viewsText = (n: number) => n.toLocaleString('en-IN');
/** "a year", "a month", "6 months": how the reward is said in a sentence. */
export const rewardLength = (n: number) => (n === 12 ? 'a year' : n === 1 ? 'a month' : `${n} months`);
export const followersShort = (n: number) =>
  n >= 1_000_000 ? `${+(Math.floor(n / 100_000) / 10).toFixed(1)}M` : n >= 1000 ? `${+(Math.floor(n / 100) / 10).toFixed(1)}K` : `${n}`;

const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);
/** The day it is in India at that moment, as `YYYY-MM-DD`. */
export const indiaDate = (at: string) => new Date(Date.parse(at) + 5.5 * 3600_000).toISOString().slice(0, 10);

/** A day as people say it: "Mon, 29 Dec". */
export function dayLabel(day: string | null | undefined): string {
  if (!day) return '';
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]}, ${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
}

// ── Saying it ─────────────────────────────────────────────────────

type Who = Partial<Pick<FirstCollab, 'goal_views' | 'views' | 'followers' | 'post_on' | 'idea' | 'reel_due_at'>> | null | undefined;
type Terms = Partial<FirstCollabTerms> | undefined;
const NAME = /\{([a-z_]+)\}/g;

function values(t: Terms, c: Who): Partial<Record<CollabVar, string>> {
  const has = (n: number | null | undefined): n is number => typeof n === 'number';
  return {
    ...(has(c?.goal_views) ? { goal: viewsText(c.goal_views) } : {}),
    ...(has(c?.views) ? { views: viewsText(c.views) } : {}),
    ...(has(c?.followers) ? { followers: followersShort(c.followers) } : {}),
    ...(c?.post_on ? { day: dayLabel(c.post_on) } : {}),
    ...(c?.reel_due_at ? { back_by: dayLabel(indiaDate(c.reel_due_at)) } : {}),
    ...(c?.idea ? { idea: collabSay(t, `idea_${c.idea}`) } : {}),
    ...(has(t?.min_followers) ? { min_followers: followersShort(t.min_followers) } : {}),
    ...(t?.reward_months ? { reward: rewardLength(t.reward_months) } : {}),
    grace: days(t?.grace_days ?? 2),
    ...(has(t?.post_days) ? { post_days: `${t.post_days}` } : {}),
    ...(t?.pro_price ? { price: t.pro_price } : {}),
  };
}

/** One text for one creator. Empty when something in it is not known: draw nothing then. */
export function collabSay(t: Terms, key: CollabTextKey, c?: Who): string {
  const fill = (text: string): string | null => {
    // An idea has no names in it, so this never goes round in circles.
    const known = text.includes('{') ? values(t, c) : {};
    let missing = false;
    const out = text.replace(NAME, (_, name: string) => {
      const v = known[name as CollabVar];
      if (v === undefined) missing = true;
      return v ?? '';
    });
    return missing ? null : out;
  };
  const own = t?.copy?.text?.[key];
  return (typeof own === 'string' && own.trim() ? fill(own) : null) ?? fill(COLLAB_TEXT[key].text) ?? '';
}

// ── Checking what the team typed ──────────────────────────────────

/** Why a text cannot be used, in words for the person typing it. Null when it is fine. */
export function collabTextProblem(key: CollabTextKey, text: string): string | null {
  const def: CollabTextDef = COLLAB_TEXT[key];
  const said = text.trim();
  if (!said) return null; // Empty means: back to the built-in words.
  if (said.length > def.max) return `Too long: ${said.length} of ${def.max} letters`;
  for (const [, name] of said.matchAll(NAME)) if (!Object.hasOwn(COLLAB_VARS, name)) return `{${name}} is not a name we can fill in`;
  if (/[{}]/.test(said.replace(NAME, ''))) return 'A { or } is not closed';
  if (key.startsWith('idea_') && said.includes('{')) return 'Names in braces do not work in an idea';
  // A name this text never had may be unknown on that screen, and the edit would then not show.
  const usual = new Set([...def.text.matchAll(NAME)].map((m) => m[1]));
  const always = new Set(['reward', 'grace', 'post_days', 'min_followers', ...(def.screen === 'locked' ? [] : ['goal', 'followers'])]);
  for (const [, name] of said.matchAll(NAME)) if (!usual.has(name) && !always.has(name)) return `{${name}} is not known on this screen`;
  if (def.keep && !said.toLowerCase().includes(def.keep)) return `Keep ${def.keep} in it`;
  return null;
}

/**
 * What was typed, cut down to what really differs. `strict` names the first problem
 * (saving); without it a bad entry is dropped, so one bad row can never break a screen.
 */
export function cleanCollabCopy(raw: unknown, artFrom: string, strict = false): { copy: CollabCopy; problem: string | null } {
  const copy: CollabCopy = { text: {}, art: {} };
  let problem: string | null = null;
  const part = (name: 'text' | 'art') => {
    const v = (raw as Record<string, unknown> | null)?.[name];
    return v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : [];
  };
  for (const [key, value] of part('text')) {
    const known = Object.hasOwn(COLLAB_TEXT, key);
    const why = !known || typeof value !== 'string' ? 'This text does not exist' : collabTextProblem(key as CollabTextKey, value);
    if (why) problem ??= known ? `${COLLAB_TEXT[key as CollabTextKey].label}: ${why}` : `${key}: ${why}`;
    else {
      const said = (value as string).trim().replace(/\s*\n\s*/g, ' ');
      if (said && said !== COLLAB_TEXT[key as CollabTextKey].text) copy.text[key as CollabTextKey] = said;
    }
  }
  for (const [key, value] of part('art')) {
    if (value === null || value === '') continue;
    if (Object.hasOwn(COLLAB_ART, key) && typeof value === 'string' && artFrom && value.startsWith(artFrom) && value.length < 400) copy.art[key as CollabArtKey] = value;
    else problem ??= 'That picture was not uploaded here';
  }
  return strict ? { copy, problem } : { copy, problem: null };
}
