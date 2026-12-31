/**
 * The first collab with Influnet itself (migration 224): what the app says, and
 * the answers in its guided chat. Creators tap, they never type, so every
 * question here has its answer written in advance.
 */

export type FirstCollabStatus = 'offered' | 'accepted' | 'planned' | 'counting' | 'won' | 'missed';
export type ReelIdeaKey = 'projects' | 'profile' | 'day';
export type HelpWay = 'call' | 'app';
export type HelpTime = 'morning' | 'afternoon' | 'evening';

export interface FirstCollab {
  status: FirstCollabStatus;
  attempt: number;
  followers: number;
  goal_views: number;
  offered_at: string;
  seen_at: string | null;
  accepted_at: string | null;
  /** India date, `YYYY-MM-DD`. */
  post_by: string | null;
  idea: ReelIdeaKey | null;
  post_on: string | null;
  reel_url: string | null;
  reel_checks: ReelCheck[] | null;
  posted_at: string | null;
  count_until: string | null;
  views: number;
  proof_status: 'pending' | 'approved' | 'rejected' | null;
  proof_views: number | null;
  proof_note: string | null;
  reward_until: string | null;
  reward_manual: boolean;
}

export interface FirstCollabTerms {
  min_followers: number;
  post_days: number;
  count_days: number;
  reward_months: number;
  consolation_months: number;
  /** "Have the team contact me" is offered (migration 270). Missing on an older server: it was then always offered. */
  help_open?: boolean;
}

export const collabHelpOpen = (t: FirstCollabTerms | undefined) => t?.help_open !== false;

/** What GET /api/first-collab answers. */
export interface FirstCollabState {
  enabled: boolean;
  /** Null until it is offered. */
  collab: FirstCollab | null;
  /** Why there is none yet: too few followers, or an Instagram not proven. */
  locked: { reason: 'followers' | 'verify'; followers: number | null } | null;
  terms: FirstCollabTerms;
  /** What they have done and asked so far, oldest first: the guided chat is drawn from it. */
  trail: { kind: string; detail: string | null }[];
  help: { way: HelpWay; created_at: string } | null;
  handle: string | null;
}

export interface ReelCheck {
  key: 'account' | 'date' | 'tag' | 'ad';
  /** Null when Instagram could not be read: the team looks instead. */
  ok: boolean | null;
}

export const REEL_IDEAS: { key: ReelIdeaKey; title: string; body: string }[] = [
  { key: 'projects', title: 'How I keep every brand deal in one place', body: 'Show your projects, chat and payments' },
  { key: 'profile', title: 'My creator page in 20 seconds', body: 'Open your Influnet link and scroll it' },
  { key: 'day', title: 'A day in my life as a creator', body: 'Work in Influnet for one short moment' },
];
export const reelIdea = (key: string | null | undefined) => REEL_IDEAS.find((i) => i.key === key) ?? null;

export const REEL_MUSTS = ['Influnet shown on screen', '@influnet tagged', '#ad at the start of the caption'] as const;

export const REEL_CHECK_TEXT: Record<ReelCheck['key'], { name: string; good: string; bad: string; fix: string }> = {
  account: { name: 'The right account', good: 'Posted on your account', bad: 'This reel is from another account', fix: 'Send a reel from your verified Instagram.' },
  date: { name: 'The posting date', good: 'Posted after you said yes', bad: 'This reel is older than the collab', fix: 'Post a new reel, then send its link.' },
  tag: { name: 'The @influnet tag', good: '@influnet is tagged', bad: '@influnet is missing', fix: 'Edit your caption and add @influnet.' },
  ad: { name: 'The #ad label', good: '#ad is there', bad: '#ad is missing', fix: 'Edit your caption and put #ad at the start.' },
};

/** Why someone put it off. One tap, so the offer can get better. */
export const LATER_REASONS = [
  { key: 'busy', label: 'I am busy right now' },
  { key: 'paid', label: 'I only do paid collabs' },
  { key: 'fit', label: 'It does not fit my page' },
  { key: 'unsure', label: 'I am not sure how it works' },
] as const;
export type LaterReason = (typeof LATER_REASONS)[number]['key'];

export const HELP_TIMES: { key: HelpTime; label: string }[] = [
  { key: 'morning', label: 'Morning' },
  { key: 'afternoon', label: 'Afternoon' },
  { key: 'evening', label: 'Evening' },
];

const views = (n: number) => n.toLocaleString('en-IN');
const months = (n: number) => (n === 12 ? 'one year' : n === 1 ? 'one month' : `${n} months`);
/** "a year", "a month", "6 months": how the reward is said in a sentence. */
export const rewardLength = (n: number) => (n === 12 ? 'a year' : n === 1 ? 'a month' : `${n} months`);
export const followersShort = (n: number) =>
  n >= 1_000_000 ? `${+(Math.floor(n / 100_000) / 10).toFixed(1)}M` : n >= 1000 ? `${+(Math.floor(n / 100) / 10).toFixed(1)}K` : `${n}`;

export interface CollabQuestion {
  key: string;
  group: 'Before saying yes' | 'Making the reel' | 'After posting';
  q: string;
  a: (c: { goal_views: number; followers: number }, t: FirstCollabTerms) => string;
}

export const COLLAB_QUESTIONS: CollabQuestion[] = [
  { key: 'what', group: 'Before saying yes', q: 'What do I have to do?', a: () => 'Post one reel about Influnet on your Instagram, 20 seconds or longer. You get three ideas to pick from.' },
  { key: 'get', group: 'Before saying yes', q: 'What do I get?', a: (_c, t) => `Influnet Pro free for ${months(t.reward_months)}, once your reel reaches its goal.` },
  { key: 'money', group: 'Before saying yes', q: 'Is there money for this one?', a: () => 'Not for this one. The reward is Pro. Collabs with brands on Influnet can pay you money.' },
  { key: 'why', group: 'Before saying yes', q: 'Why did I get this?', a: (c, t) => (c.followers >= t.min_followers ? `Your Instagram is verified and has ${followersShort(c.followers)} followers. Every verified creator with ${followersShort(t.min_followers)} or more gets this once.` : 'Our team picked you for it.') },
  { key: 'goal', group: 'Before saying yes', q: 'How is my goal set?', a: (c) => `By your follower count. Yours is ${views(c.goal_views)} views, and it does not change.` },
  { key: 'no', group: 'Before saying yes', q: 'What if now is not a good time?', a: (_c, t) => `Tap Not now and we will remind you later.${collabHelpOpen(t) ? ' Or ask our team to contact you, and we will find a way that works for you.' : ' It stays open for you.'}` },
  { key: 'charge', group: 'Before saying yes', q: 'Will I be charged after it ends?', a: () => 'No. You go back to Free when it ends, unless you choose to pay.' },
  { key: 'must', group: 'Making the reel', q: 'What must be in it?', a: () => 'Show Influnet on screen, tag @influnet, and start your caption with #ad.' },
  { key: 'ad', group: 'Making the reel', q: 'Why do I write #ad?', a: () => 'You get something in return, so advertising rules in India ask for a clear label. Brands will ask you for it too.' },
  { key: 'own', group: 'Making the reel', q: 'Can I use my own idea?', a: () => 'Yes. Pick any idea to continue, then film it your way. Only the three musts matter.' },
  { key: 'language', group: 'Making the reel', q: 'Which language?', a: () => 'Any language you usually post in.' },
  { key: 'review', group: 'Making the reel', q: 'Do you check it before I post?', a: () => 'Not this time. Brands usually review a draft before you post, so expect that step in your next collab.' },
  { key: 'day', group: 'Making the reel', q: 'Can I change my posting day?', a: (_c, t) => `Yes, any time before you post. Try to post within ${t.post_days} days of accepting.` },
  { key: 'story', group: 'Making the reel', q: 'Do posts or stories count?', a: () => 'No, only the reel. Sharing it to your story is a good way to get more views.' },
  { key: 'boost', group: 'Making the reel', q: 'Can I boost it with ads?', a: () => 'Please do not. Only normal views count.' },
  { key: 'count', group: 'After posting', q: 'How are views counted?', a: (_c, t) => `By the number Instagram shows on your reel in the ${t.count_days} days after you post. Send a screenshot of your reel insights and a person on our team checks it.` },
  { key: 'miss', group: 'After posting', q: 'What if I miss the goal?', a: (_c, t) => (t.consolation_months ? `You still get Pro for ${months(t.consolation_months)}, and one more try with a new reel.` : 'You get one more try with a new reel.') },
  { key: 'start', group: 'After posting', q: 'When does Pro start?', a: () => 'As soon as our team confirms your reel reached the goal.' },
  { key: 'paying', group: 'After posting', q: 'I already pay for Pro', a: () => 'Your free time is added after the time you have already paid for.' },
  { key: 'delete', group: 'After posting', q: 'Can I delete the reel later?', a: () => 'Please keep it up for 30 days after you reach the goal.' },
];
export const collabQuestion = (key: string) => COLLAB_QUESTIONS.find((q) => q.key === key) ?? null;

/** The replies offered under the chat, by step. The first step's button comes from the screen. */
export const QUICK_QUESTIONS: Record<FirstCollabStatus, string[]> = {
  offered: ['what', 'get'],
  accepted: ['must', 'count'],
  planned: ['day', 'ad'],
  counting: ['count', 'miss'],
  won: ['paying', 'delete'],
  missed: ['start', 'story'],
};

const REEL_LINK = /^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/(?:[a-z0-9._]{1,30}\/)?(?:reels?|p)\/([A-Za-z0-9_-]{5,40})(?:[/?#].*)?$/i;

/** The reel behind a pasted Instagram link, or null when it is not one. */
export function parseReelLink(raw: string): { code: string; url: string } | null {
  const code = REEL_LINK.exec(raw.trim())?.[1];
  return code ? { code, url: `https://www.instagram.com/reel/${code}/` } : null;
}

/** Checks a reel's own page answers against the three things a machine can see. */
export function checkReel(
  reel: { owner: string | null; caption: string | null; takenAt: string | null } | null,
  want: { handle: string | null; acceptedAt: string | null },
): ReelCheck[] {
  const caption = reel?.caption ?? null;
  const taken = reel?.takenAt ? Date.parse(reel.takenAt) : NaN;
  const since = want.acceptedAt ? Date.parse(want.acceptedAt) : NaN;
  const has = (re: RegExp) => (caption === null ? null : re.test(caption));
  return [
    { key: 'account', ok: reel?.owner && want.handle ? reel.owner.toLowerCase() === want.handle.toLowerCase().replace(/^@/, '') : null },
    { key: 'date', ok: Number.isNaN(taken) || Number.isNaN(since) ? null : taken >= since },
    { key: 'tag', ok: has(/@influnet\b/i) },
    { key: 'ad', ok: has(/(^|[^\w])#ad\b/i) },
  ];
}

/** Today in India, plus `days`, as `YYYY-MM-DD`. */
export const indiaDay = (days = 0, now = Date.now()) => new Date(now + 5.5 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);

/** Whose move, said in a few words, for the cards on Home, Requests and Projects. */
export function firstCollabCard(c: FirstCollab, t: FirstCollabTerms, today = indiaDay()): { title: string; body: string; button: string; yours: boolean } {
  switch (c.status) {
    case 'offered':
      return { title: 'Influnet wants to collab', body: `One reel from you, Pro free for ${rewardLength(t.reward_months)}.`, button: 'See the request', yours: true };
    case 'accepted':
      return { title: 'Pick your reel idea', body: 'Three ideas are ready for you.', button: 'Pick an idea', yours: true };
    case 'planned':
      return c.post_on && c.post_on > today
        ? { title: 'Your Influnet reel', body: reelIdea(c.idea)?.title ?? 'Post on the day you picked.', button: 'See the plan', yours: false }
        : { title: c.post_on === today ? 'Today is reel day' : 'Time to post your reel', body: 'Posted it? Send us the link.', button: 'Open the plan', yours: true };
    case 'counting':
      return c.proof_status === 'pending'
        ? { title: 'We are checking your views', body: 'A person looks within one working day.', button: 'See your reel', yours: false }
        : { title: c.views > 0 ? `${views(Math.max(0, c.goal_views - c.views))} views to go` : 'Your reel is counting', body: 'Send a screenshot of your views.', button: 'Send my views', yours: true };
    case 'won':
      return { title: `Pro is yours for ${rewardLength(t.reward_months)}`, body: `${views(c.views)} views on your Influnet reel.`, button: 'See it', yours: false };
    case 'missed':
      return c.attempt === 1
        ? { title: 'One more try is open', body: `Post a new reel for ${rewardLength(t.reward_months)} of Pro.`, button: 'Try again', yours: true }
        : { title: 'Your Influnet collab is done', body: `${views(c.views)} views. Thank you for making it.`, button: 'See it', yours: false };
  }
}

export interface ChatLine {
  from: 'influnet' | 'me';
  text: string;
}

/** A day as people say it: "Mon, 29 Dec". */
export function dayLabel(day: string | null | undefined): string {
  if (!day) return '';
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]}, ${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
}

/**
 * The guided chat, rebuilt from what they did. Nothing is stored as a message, so
 * better wording here improves every conversation at once.
 */
export function collabChat(state: Pick<FirstCollabState, 'collab' | 'terms' | 'trail'>, name: string | null): ChatLine[] {
  const { collab: c, terms: t, trail } = state;
  if (!c) return [];
  const us = (text: string): ChatLine => ({ from: 'influnet', text });
  const me = (text: string): ChatLine => ({ from: 'me', text });
  const lines = [
    us(`Hi ${name ?? 'there'}, and welcome. This is your first collab, so we will take you through it one step at a time.`),
    us(`You post one reel about Influnet. If it reaches ${views(c.goal_views)} views in ${t.count_days} days, you get Pro free for ${rewardLength(t.reward_months)}.`),
  ];
  for (const { kind, detail } of trail) {
    switch (kind) {
      case 'question': {
        const q = collabQuestion(detail ?? '');
        if (q) lines.push(me(q.q), us(q.a(c, t)));
        break;
      }
      case 'accept':
        lines.push(me('Yes, I am in.'), us('Great, your first collab has started. Pick a reel idea and the day you will post.'));
        break;
      case 'later':
        lines.push(me(LATER_REASONS.find((r) => r.key === detail)?.label ?? 'Not now'), us(`No problem, it stays open for you. We will remind you.${collabHelpOpen(t) ? ' If you want to talk it through, ask our team to contact you.' : ''}`));
        break;
      case 'plan': {
        const [idea, day] = (detail ?? '').split(' ');
        lines.push(me(`${reelIdea(idea)?.title ?? 'My own idea'}, on ${dayLabel(day)}.`), us(`Nice pick. Remember the three musts: ${REEL_MUSTS.join(', ')}. Send us the link once it is up.`));
        break;
      }
      case 'link':
        lines.push(me('My reel is up.'), us(`Got it. Your views count for ${t.count_days} days. Send a screenshot of your insights any time.`));
        break;
      case 'views':
        lines.push(me(`My reel is at ${views(Number(detail) || 0)} views.`), us('Thank you. A person on our team checks it within one working day.'));
        break;
      case 'retry':
        lines.push(me('I want to try again.'), us('Good. Pick an idea and a day for your new reel.'));
        break;
      case 'help':
        lines.push(me('Please have your team contact me.'), us(detail === 'call' ? 'Done. Someone from our team will call you.' : 'Done. Our team will write to you in Support, inside the app.'));
        break;
      case 'result':
        lines.push(us(
          detail === 'won' ? `You reached your goal. Pro is yours for ${rewardLength(t.reward_months)}.`
          : detail === 'missed' ? `Your reel has finished counting at ${views(c.views)} views.`
          : detail === 'rejected' ? 'We could not use that screenshot. Please send another one.'
          : 'We checked your views and updated your goal.'));
        break;
    }
  }
  return lines;
}

/**
 * What the team writes to a creator whose phone gets no notifications: the first
 * draft of an email or a WhatsApp message. Null when there is nothing left to ask.
 */
export function collabLetter(
  c: Pick<FirstCollab, 'status' | 'attempt' | 'followers' | 'goal_views' | 'post_on'>,
  t: Pick<FirstCollabTerms, 'min_followers' | 'count_days' | 'reward_months'>,
  name: string | null | undefined,
  today = indiaDay(),
): { title: string; body: string } | null {
  const first = name?.trim().split(/\s+/)[0];
  const say = (title: string, body: string) => ({ title, body: `Hi ${first || 'there'}, ${body}` });
  const goal = `${views(c.goal_views)} views in ${t.count_days} days`;
  const prize = `Influnet Pro free for ${rewardLength(t.reward_months)}`;
  switch (c.status) {
    case 'offered':
      return say('Influnet wants to collab with you', `your first collab request on Influnet is here, and it is from us. Post one reel about Influnet. If it reaches ${goal}, you get ${prize}. Open the Influnet app to say yes or to ask a question.`);
    case 'accepted':
      return say('Pick your reel idea', `you said yes to a collab with Influnet. The next step is small: open the Influnet app, pick one of three reel ideas and the day you will post. Reach ${goal} and you get ${prize}.`);
    case 'planned':
      return c.post_on && c.post_on > today
        ? say('Your reel day is coming up', `you planned your Influnet reel for ${dayLabel(c.post_on)}. Show Influnet on screen, tag @influnet and start the caption with #ad. Once it is up, send us the link in the Influnet app.`)
        : say('Is your Influnet reel up?', `you planned your Influnet reel for ${dayLabel(c.post_on) || 'this week'}. If it is posted, send us the link in the Influnet app so your views start to count. If not, you can pick a new day there.`);
    case 'counting':
      return say('How many views does your reel have?', `your Influnet reel is counting. Open the Influnet app and send a screenshot of your views. At ${views(c.goal_views)} views you get ${prize}.`);
    case 'missed':
      return c.attempt === 1 ? say('One more try is open', `your last reel did not reach its goal, and you can post one more. Reach ${goal} and you get ${prize}. Open the Influnet app to try again.`) : null;
    case 'won':
      return null;
  }
}

/** Something is still to be done, so it belongs on Home and in Projects. */
export const collabOpen = (c: FirstCollab) => c.status !== 'won' && !(c.status === 'missed' && c.attempt === 2);
