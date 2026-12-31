/**
 * The first collab with Influnet itself (migration 224): what the app says, and
 * the answers in its guided chat. Creators tap, they never type, so every
 * question here has its answer written in advance. The words themselves are in
 * first-collab-text.ts, where the team can change them without an app update.
 */

import { COLLAB_TEXT, collabSay, dayLabel, rewardLength, viewsText as views, type CollabCopy, type CollabTextKey } from './first-collab-text';

export { dayLabel, followersShort, rewardLength } from './first-collab-text';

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
  /**
   * Always false since 2026-12-31: creators write to Influnet Support instead. Still
   * sent, because apps from before that show "Have the team contact me" without it.
   */
  help_open?: boolean;
  /** What Pro costs without the collab, ready to show: "₹999 a month". */
  pro_price?: string;
  /** Words and pictures the team changed (migration 290). */
  copy?: CollabCopy;
}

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

export const REEL_IDEA_KEYS: readonly ReelIdeaKey[] = ['projects', 'profile', 'day'];
/** An idea as it is called now. */
export const reelIdeaTitle = (key: string | null | undefined, t?: FirstCollabTerms) =>
  REEL_IDEA_KEYS.includes(key as ReelIdeaKey) ? collabSay(t, `idea_${key as ReelIdeaKey}`) : null;
/** The built-in words, for a list in the console or a reminder. */
export const reelIdea = (key: string | null | undefined) => {
  const title = reelIdeaTitle(key);
  return title ? { key: key as ReelIdeaKey, title, body: COLLAB_TEXT[`idea_${key as ReelIdeaKey}_body`].text } : null;
};

export const REEL_CHECK_TEXT: Record<ReelCheck['key'], { name: string; good: string; bad: string; fix: string }> = {
  account: { name: 'The right account', good: 'Posted on your account', bad: 'This reel is from another account', fix: 'Send a reel from your verified Instagram.' },
  date: { name: 'The posting date', good: 'Posted after you said yes', bad: 'This reel is older than the collab', fix: 'Post a new reel, then send its link.' },
  tag: { name: 'The @influnet tag', good: '@influnet is tagged', bad: '@influnet is missing', fix: 'Edit your caption and add @influnet.' },
  ad: { name: 'The #ad label', good: '#ad is there', bad: '#ad is missing', fix: 'Edit your caption and put #ad at the start.' },
};

/** Why someone put it off. One tap, so the offer can get better. */
export const LATER_KEYS = ['busy', 'paid', 'fit', 'unsure'] as const;
export type LaterReason = (typeof LATER_KEYS)[number];
export const LATER_REASONS = LATER_KEYS.map((key) => ({ key, label: COLLAB_TEXT[`later_${key}`].text as string }));

export interface CollabQuestion {
  key: string;
  group: 'Before saying yes' | 'Making the reel' | 'After posting';
  /** As built in. `ask` is how it is worded now. */
  q: string;
  ask: (t?: FirstCollabTerms) => string;
  a: (c: { goal_views: number; followers: number }, t: FirstCollabTerms) => string;
}

const QUESTION_GROUPS = {
  'Before saying yes': ['what', 'get', 'money', 'why', 'goal', 'no', 'charge'],
  'Making the reel': ['must', 'ad', 'own', 'language', 'review', 'day', 'story', 'boost'],
  'After posting': ['count', 'miss', 'start', 'paying', 'delete', 'problem'],
} as const;

/** The words are in first-collab-text.ts; which answer fits is decided here. */
export const COLLAB_QUESTIONS: CollabQuestion[] = Object.entries(QUESTION_GROUPS).flatMap(([group, keys]) =>
  keys.map((key) => ({
    key,
    group: group as CollabQuestion['group'],
    q: COLLAB_TEXT[`q_${key}`].text,
    ask: (t) => collabSay(t, `q_${key}`),
    a: (c, t) => {
      const fits: CollabTextKey =
        key === 'why' && c.followers < t.min_followers ? 'a_why_picked'
        : key === 'miss' && !t.consolation_months ? 'a_miss_none'
        : `a_${key}`;
      return collabSay(t, fits, c);
    },
  })),
);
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
  const say = (key: CollabTextKey) => collabSay(t, key, c);
  switch (c.status) {
    case 'offered':
      return { title: say('card_offered'), body: say('card_offered_body'), button: say('card_offered_button'), yours: true };
    case 'accepted':
      return { title: say('card_accepted'), body: say('card_accepted_body'), button: say('card_accepted_button'), yours: true };
    case 'planned':
      return c.post_on && c.post_on > today
        ? { title: say('card_planned'), body: reelIdeaTitle(c.idea, t) ?? 'Post on the day you picked.', button: 'See the plan', yours: false }
        : { title: say(c.post_on === today ? 'card_today' : 'card_late'), body: say('card_post_body'), button: 'Open the plan', yours: true };
    case 'counting':
      return c.proof_status === 'pending'
        ? { title: 'We are checking your views', body: say('checking_body'), button: 'See your reel', yours: false }
        : { title: say(c.views > 0 ? 'card_counting' : 'count_title'), body: say('card_counting_body'), button: 'Send my views', yours: true };
    case 'won':
      return { title: say('card_won'), body: `${views(c.views)} views on your Influnet reel.`, button: 'See it', yours: false };
    case 'missed':
      return c.attempt === 1
        ? { title: say('card_missed'), body: say('card_missed_body'), button: say('missed_button'), yours: true }
        : { title: 'Your Influnet collab is done', body: `${views(c.views)} views. Thank you for making it.`, button: 'See it', yours: false };
  }
}

export interface ChatLine {
  from: 'influnet' | 'me';
  text: string;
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
  const say = (key: CollabTextKey) => us(collabSay(t, key, c));
  const lines = [us(`Hi ${name ?? 'there'}, ${collabSay(t, 'chat_hello', c)}`), say('chat_deal')];
  for (const { kind, detail } of trail) {
    switch (kind) {
      case 'question': {
        const q = collabQuestion(detail ?? '');
        if (q) lines.push(me(q.ask(t)), us(q.a(c, t)));
        break;
      }
      case 'accept':
        lines.push(me('Yes, I am in.'), say('chat_accept'));
        break;
      case 'later':
        lines.push(me(LATER_KEYS.includes(detail as LaterReason) ? collabSay(t, `later_${detail as LaterReason}`) : 'Not now'), say('chat_later'));
        break;
      case 'plan': {
        const [idea, day] = (detail ?? '').split(' ');
        lines.push(me(`${reelIdeaTitle(idea, t) ?? 'My own idea'}, on ${dayLabel(day)}.`), say('chat_plan'));
        break;
      }
      case 'link':
        lines.push(me('My reel is up.'), say('chat_link'));
        break;
      case 'views':
        lines.push(me(`My reel is at ${views(Number(detail) || 0)} views.`), say('chat_views'));
        break;
      case 'retry':
        lines.push(me('I want to try again.'), say('chat_retry'));
        break;
      case 'help':
        lines.push(me('Please have your team contact me.'), us(detail === 'call' ? 'Done. Someone from our team will call you.' : 'Done. Our team will write to you in Support, inside the app.'));
        break;
      case 'result':
        lines.push(
          detail === 'won' ? say('chat_won')
          : detail === 'missed' ? say('chat_missed')
          : us(detail === 'rejected' ? 'We could not use that screenshot. Please send another one.' : 'We checked your views and updated your goal.'));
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
