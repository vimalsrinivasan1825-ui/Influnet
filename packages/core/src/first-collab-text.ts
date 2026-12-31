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
  { key: 'count', title: 'Counting views', note: 'While the reel is running' },
  { key: 'won', title: 'They won', note: 'The goal is reached' },
  { key: 'missed', title: 'Goal missed', note: 'With one more try' },
  { key: 'chat', title: 'Guided chat', note: 'What Influnet says at each step' },
  { key: 'answers', title: 'Questions and answers', note: 'What they can tap in the chat' },
  { key: 'card', title: 'Card in the app', note: 'On Home, Requests and Projects' },
  { key: 'locked', title: 'Not open yet', note: 'Before they qualify' },
] as const;
export type CollabScreenKey = (typeof COLLAB_SCREENS)[number]['key'];

/** What the names in braces stand for, as the team reads it. */
export const COLLAB_VARS = {
  goal: 'their goal in views', views: 'views so far', left: 'views still to go', followers: 'their followers', min_followers: 'followers needed',
  reward: 'how long Pro is free', consolation: 'Pro for a missed goal', count_days: 'days the views count', post_days: 'days to post in', day: 'the day they post', idea: 'the idea they picked', price: 'the normal price of Pro',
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
  reward_label: title('request', 'Reward card, small line', 'What you win'),
  reward_title: title('request', 'Reward card, title', 'Influnet Pro, free for {reward}'),
  reward_price: title('request', 'Reward card, crossed out (not in the store apps)', '{price}'),
  reward_body: body('request', 'Reward card, before they start', 'Reach {goal} views in {count_days} days and Pro is yours. No card needed.'),
  reward_started: body('request', 'Reward card, once they started', 'You have started. Reach {goal} views and Pro is yours for {reward}, without paying.'),
  do_title: title('request', 'What to do, title', 'What you will do'),
  do_body: body('request', 'What to do', 'Post a reel of 20 seconds or more that shows Influnet. Tag @influnet and start the caption with #ad. Three ideas are ready for you.', '#ad'),
  do_miss: body('request', 'If they miss the goal', 'If you miss the goal, you still get Pro for {consolation} and one more try.'),
  offer_yes: button('request', 'Main button', 'Yes, let’s do it'),
  offer_ask: button('request', 'Second button', 'Ask first'),
  offer_later: button('request', 'Third button', 'Not now'),
  step_yes: title('request', 'Step 1', 'Say yes'),
  step_plan: title('request', 'Step 2', 'Pick your idea and day'),
  step_post: title('request', 'Step 3', 'Post your reel'),
  step_views: title('request', 'Step 4', 'Reach {goal} views'),
  step_reward: title('request', 'Step 5', 'Pro free for {reward}'),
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

  // Counting
  count_title: title('count', 'Title', 'Your reel is counting'),
  count_sub: body('count', 'Under the title', 'Reach {goal} views for {reward} of Pro.'),
  views_title: title('count', 'Send views, title', 'Send your views'),
  views_body: body('count', 'Send views', 'Open your reel in Instagram, tap View insights and take a screenshot.'),
  checking_title: title('count', 'While we check, title', 'We are checking your screenshot'),
  checking_body: body('count', 'While we check', 'A person on our team looks within one working day.'),

  // Won
  won_title: title('won', 'Title', 'You did it'),
  won_sub: body('won', 'Under the title', '{views} views. Pro is yours for {reward}.'),
  won_body: body('won', 'What now', 'Apply to as many campaigns as you like. Please keep your reel up for 30 days.'),
  won_button: button('won', 'Button', 'See campaigns'),

  // Missed
  missed_title: title('missed', 'Title', 'So close'),
  missed_title_last: title('missed', 'Title after the second try', 'That is a wrap'),
  missed_sub: body('missed', 'Under the title', 'Your reel reached {views} of {goal} views.'),
  missed_body: body('missed', 'One more try', 'You can post one more reel for {reward} of Pro. The goal stays the same.'),
  missed_body_last: body('missed', 'After the second try', 'Thank you for making it. You now know how a collab runs, and brands work the same way.'),
  missed_button: button('missed', 'Button', 'Try again'),

  // The guided chat
  chat_hello: body('chat', 'First message, after "Hi name,"', 'and welcome. This is your first collab, so we will take you through it one step at a time.'),
  chat_deal: body('chat', 'Second message', 'You post one reel about Influnet. If it reaches {goal} views in {count_days} days, you get Pro free for {reward}.'),
  chat_accept: body('chat', 'After they say yes', 'Great, your first collab has started. Pick a reel idea and the day you will post.'),
  chat_later: body('chat', 'After Not now', 'No problem, it stays open for you. We will remind you.'),
  chat_plan: body('chat', 'After they plan', 'Nice pick. Show Influnet on screen, tag @influnet and start the caption with #ad. Send us the link once it is up.', '#ad'),
  chat_link: body('chat', 'After they send the link', 'Got it. Your views count for {count_days} days. Send a screenshot of your insights any time.'),
  chat_views: body('chat', 'After they send views', 'Thank you. A person on our team checks it within one working day.'),
  chat_retry: body('chat', 'After Try again', 'Good. Pick an idea and a day for your new reel.'),
  chat_won: body('chat', 'When they win', 'You reached your goal. Pro is yours for {reward}.'),
  chat_missed: body('chat', 'When they miss it', 'Your reel has finished counting at {views} views.'),

  // Questions and answers
  q_what: ask('What do I have to do?'), a_what: answer('Post one reel about Influnet on your Instagram, 20 seconds or longer. You get three ideas to pick from.'),
  q_get: ask('What do I get?'), a_get: answer('Influnet Pro free for {reward}, once your reel reaches its goal.'),
  q_money: ask('Is there money for this one?'), a_money: answer('Not for this one. The reward is Pro. When you work with a brand on Influnet, they pay you in the project.'),
  q_why: ask('Why did I get this?'), a_why: answer('Your Instagram is verified and has {followers} followers. Every verified creator with {min_followers} or more gets this once.'),
  a_why_picked: answer('Our team picked you for it.', 'Answer when our team picked them'),
  q_goal: ask('How is my goal set?'), a_goal: answer('By your follower count. Yours is {goal} views, and it does not change.'),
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
  q_count: ask('How are views counted?'), a_count: answer('By the number Instagram shows on your reel in the {count_days} days after you post. Send a screenshot of your reel insights and a person on our team checks it.'),
  q_miss: ask('What if I miss the goal?'), a_miss: answer('You still get Pro for {consolation}, and one more try with a new reel.'),
  a_miss_none: answer('You get one more try with a new reel.', 'Answer when a miss gives no Pro'),
  q_start: ask('When does Pro start?'), a_start: answer('As soon as our team confirms your reel reached the goal.'),
  q_paying: ask('I already pay for Pro'), a_paying: answer('Your free time is added after the time you have already paid for.'),
  q_delete: ask('Can I delete the reel later?'), a_delete: answer('Please keep it up for 30 days after you reach the goal.'),
  q_problem: ask('Something is not working'), a_problem: answer('Write to Influnet Support and tell us what happened. Tap Get help below to open it.'),

  // The card on Home, Requests and Projects
  card_offered: title('card', 'New request', 'Influnet wants to collab'), card_offered_body: body('card', 'New request, line', 'One reel from you, Pro free for {reward}.'), card_offered_button: button('card', 'New request, button', 'See the request'),
  card_accepted: title('card', 'Said yes', 'Pick your reel idea'), card_accepted_body: body('card', 'Said yes, line', 'Three ideas are ready for you.'), card_accepted_button: button('card', 'Said yes, button', 'Pick an idea'),
  card_planned: title('card', 'Planned', 'Your Influnet reel'), card_today: title('card', 'Reel day', 'Today is reel day'), card_late: title('card', 'After the day', 'Time to post your reel'),
  card_post_body: body('card', 'Reel day, line', 'Posted it? Send us the link.'),
  card_counting: title('card', 'Counting', '{left} views to go'), card_counting_body: body('card', 'Counting, line', 'Send a screenshot of your views.'),
  card_won: title('card', 'Won', 'Pro is yours for {reward}'), card_missed: title('card', 'Missed', 'One more try is open'), card_missed_body: body('card', 'Missed, line', 'Post a new reel for {reward} of Pro.'),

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
  counting: { screen: 'count', label: 'Picture while counting' },
  won: { screen: 'won', label: 'Picture when they win' },
  missed: { screen: 'missed', label: 'Picture when they miss it' },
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

/** A day as people say it: "Mon, 29 Dec". */
export function dayLabel(day: string | null | undefined): string {
  if (!day) return '';
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]}, ${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
}

// ── Saying it ─────────────────────────────────────────────────────

type Who = Partial<Pick<FirstCollab, 'goal_views' | 'views' | 'followers' | 'post_on' | 'idea'>> | null | undefined;
type Terms = Partial<FirstCollabTerms> | undefined;
const NAME = /\{([a-z_]+)\}/g;

function values(t: Terms, c: Who): Partial<Record<CollabVar, string>> {
  const has = (n: number | null | undefined): n is number => typeof n === 'number';
  return {
    ...(has(c?.goal_views) ? { goal: viewsText(c.goal_views) } : {}),
    ...(has(c?.views) ? { views: viewsText(c.views) } : {}),
    ...(has(c?.goal_views) && has(c?.views) ? { left: viewsText(Math.max(0, c.goal_views - c.views)) } : {}),
    ...(has(c?.followers) ? { followers: followersShort(c.followers) } : {}),
    ...(c?.post_on ? { day: dayLabel(c.post_on) } : {}),
    ...(c?.idea ? { idea: collabSay(t, `idea_${c.idea}`) } : {}),
    ...(has(t?.min_followers) ? { min_followers: followersShort(t.min_followers) } : {}),
    ...(t?.reward_months ? { reward: rewardLength(t.reward_months) } : {}),
    ...(t?.consolation_months ? { consolation: rewardLength(t.consolation_months) } : {}),
    ...(has(t?.count_days) ? { count_days: `${t.count_days}` } : {}),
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
  const always = new Set(['reward', 'count_days', 'post_days', 'min_followers', ...(def.screen === 'locked' ? [] : ['goal', 'followers'])]);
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
