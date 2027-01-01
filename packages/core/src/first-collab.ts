/**
 * The first collab with Influnet itself (migration 224): what the app says, and
 * the answers in its guided chat. Creators tap, they never type, so every
 * question here has its answer written in advance. The words themselves are in
 * first-collab-text.ts, where the team can change them without an app update.
 */

import { COLLAB_TEXT, collabSay, dayLabel, indiaDate, rewardLength, viewsText as views, type CollabCopy, type CollabTextKey } from './first-collab-text';

export { dayLabel, followersShort, indiaDate, rewardLength } from './first-collab-text';

/**
 * counting = the link is in and has not passed yet, won = they have Pro and keep the
 * reel up, missed = the reel was taken down and Pro with it. The names are older than
 * the rules (migration 300): apps already installed know only these six.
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
  /** Free Pro runs until then. Empty once it was taken back. */
  reward_until: string | null;
  reward_manual: boolean;
  /** The daily look at the reel (migration 300). An older server sends none of these. */
  reel_state?: 'up' | 'missing' | 'ended' | null;
  /** They were told it is missing, and have until then to put it back. */
  reel_due_at?: string | null;
  goal_reached_at?: string | null;
}

export interface FirstCollabTerms {
  min_followers: number;
  post_days: number;
  reward_months: number;
  /** Days to put a missing reel back. */
  grace_days?: number;
  /** Not used any more. Still sent: apps from before migration 300 say them. */
  count_days?: number;
  consolation_months?: number;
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
  /** Null when Instagram could not be read yet: the server looks again by itself. */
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
  'After posting': ['start', 'delete', 'back', 'count', 'miss', 'paying', 'problem'],
} as const;

/** The words are in first-collab-text.ts; which answer fits is decided here. */
export const COLLAB_QUESTIONS: CollabQuestion[] = Object.entries(QUESTION_GROUPS).flatMap(([group, keys]) =>
  keys.map((key) => ({
    key,
    group: group as CollabQuestion['group'],
    q: COLLAB_TEXT[`q_${key}`].text,
    ask: (t) => collabSay(t, `q_${key}`),
    a: (c, t) => {
      return collabSay(t, key === 'why' && c.followers < t.min_followers ? 'a_why_picked' : `a_${key}`, c);
    },
  })),
);
export const collabQuestion = (key: string) => COLLAB_QUESTIONS.find((q) => q.key === key) ?? null;

/** The replies offered under the chat, by step. The first step's button comes from the screen. */
export const QUICK_QUESTIONS: Record<FirstCollabStatus, string[]> = {
  offered: ['what', 'get'],
  accepted: ['must', 'start'],
  planned: ['day', 'ad'],
  counting: ['start', 'delete'],
  won: ['delete', 'count'],
  missed: ['back', 'delete'],
};

const REEL_LINK = /^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/(?:[a-z0-9._]{1,30}\/)?(?:reels?|p)\/([A-Za-z0-9_-]{5,40})(?:[/?#].*)?$/i;

/** The reel behind a pasted Instagram link, or null when it is not one. */
export function parseReelLink(raw: string): { code: string; url: string } | null {
  const code = REEL_LINK.exec(raw.trim())?.[1];
  return code ? { code, url: `https://www.instagram.com/reel/${code}/` } : null;
}

/** A reel uploaded the day before they said yes is fine: it was still made for this. */
const DATE_SLACK_MS = 86_400_000;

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
    { key: 'date', ok: Number.isNaN(taken) || Number.isNaN(since) ? null : taken >= since - DATE_SLACK_MS },
    { key: 'tag', ok: has(/@influnet\b/i) },
    { key: 'ad', ok: has(/(^|[^\w])#ad\b/i) },
  ];
}

/** Today in India, plus `days`, as `YYYY-MM-DD`. */
export const indiaDay = (days = 0, now = Date.now()) => new Date(now + 5.5 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);

/** What is going on with a reel whose link is in. Null before that, and when all is well. */
export function reelNeeds(c: FirstCollab): 'reading' | 'fix' | 'lost' | 'gone' | 'removed' | null {
  if (c.status === 'missed') return 'removed';
  if (c.status === 'won') return c.reel_state === 'missing' ? 'gone' : null;
  if (c.status !== 'counting') return null;
  return c.reel_state === 'missing' ? 'lost' : c.reel_checks?.some((k) => k.ok === false) ? 'fix' : 'reading';
}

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
    case 'counting': {
      const need = reelNeeds(c);
      return need === 'reading'
        ? { title: say('card_counting'), body: say('card_counting_body'), button: 'See your reel', yours: false }
        : { title: say(need === 'lost' ? 'lost_title' : 'card_fix'), body: say(need === 'lost' ? 'lost_sub' : 'card_fix_body'), button: 'See what to fix', yours: true };
    }
    case 'won':
      return c.reel_state === 'missing' ? { title: say('card_gone'), body: say('card_gone_body'), button: 'See what to do', yours: true }
        : { title: say('card_won'), body: say(c.goal_reached_at ? 'goal_body' : 'card_won_body'), button: 'See it', yours: false };
    case 'missed':
      return { title: say('card_missed'), body: say('card_missed_body'), button: 'See how', yours: true };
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
        lines.push(me('Please have your team contact me.'), us('We answer in Influnet Support, inside the app. You can write there any time.'));
        break;
      case 'result':
        // The other results were a person reading a screenshot, before migration 300.
        if (detail === 'won') lines.push(say('chat_won'));
        break;
      case 'reel': {
        const key = ({ fix: 'chat_fix', warn: 'chat_gone', back: 'chat_back', ended: 'chat_missed', goal: 'chat_goal' } as const)[detail ?? ''];
        if (key) lines.push(say(key));
        break;
      }
    }
  }
  return lines;
}

/**
 * What the team sends somebody about their collab, as a message in the app or an email:
 * the first draft, about the step they are on. Null when there is nothing to ask of them.
 */
export function collabLetter(
  c: Pick<FirstCollab, 'status' | 'attempt' | 'goal_views' | 'post_on' | 'reel_state' | 'reel_due_at' | 'reel_checks'>,
  t: Pick<FirstCollabTerms, 'reward_months' | 'grace_days'>,
  name: string | null | undefined,
  today = indiaDay(),
): { title: string; body: string } | null {
  const first = name?.trim().split(/\s+/)[0];
  const say = (title: string, body: string) => ({ title, body: `Hi ${first || 'there'}, ${body}` });
  const prize = `Influnet Pro free for ${rewardLength(t.reward_months)}`;
  const keep = 'Keep the reel up: we check it every day, and if it is removed, the free Pro ends.';
  switch (c.status) {
    case 'offered':
      return say('Influnet wants to collab with you', `your first collab request on Influnet is here, and it is from us. Post one reel about Influnet and you get ${prize}. ${keep} Open your collab in the Influnet app to say yes or to ask a question.`);
    case 'accepted':
      return say('Pick your reel idea', `you said yes to a collab with Influnet. The next step is small: open your collab, pick one of three reel ideas and the day you will post. Once the reel is up and you send us the link, you get ${prize}.`);
    case 'planned':
      return c.post_on && c.post_on > today
        ? say('Your reel day is coming up', `you planned your Influnet reel for ${dayLabel(c.post_on)}. Show Influnet on screen, tag @influnet and start the caption with #ad. Once it is up, send us the link in your collab and you get ${prize}.`)
        : say('Is your Influnet reel up?', `you planned your Influnet reel for ${dayLabel(c.post_on) || 'this week'}. If it is posted, send us the link in your collab and you get ${prize}. If not, you can pick a new day there.`);
    case 'counting': {
      const wrong = (c.reel_checks ?? []).filter((k) => k.ok === false).map((k) => REEL_CHECK_TEXT[k.key].fix);
      if (c.reel_state === 'missing') return say('We cannot see your reel', `we could not open the reel you sent. Please check that it is posted, that the link is right and that your account is public. Then you get ${prize}.`);
      return wrong.length ? say('One more thing on your reel', `your reel is nearly right. ${wrong.join(' ')} Then open your collab and tap check again, and you get ${prize}.`) : null;
    }
    case 'won':
      return c.reel_state === 'missing'
        ? say('Your Influnet reel is missing', `we cannot find your Influnet reel any more. Please put it back${c.reel_due_at ? ` by ${dayLabel(indiaDate(c.reel_due_at))}` : ''}, or your free Pro ends. If your account is private, make it public again.`) : null;
    case 'missed':
      return say('Your free Pro can come back', `your Influnet reel was taken down, so your free Pro ended. Put the same reel back and your Pro returns for the time that is left.${c.attempt === 1 ? ' You can also post a new one.' : ''}`);
  }
}

/** Something is still to be done, so it belongs on Home and in Projects. */
export const collabOpen = (c: FirstCollab) => c.status !== 'won' || c.reel_state === 'missing';
