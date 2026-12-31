/**
 * The words of every reminder (migration 224 decides who gets one and why).
 *
 * Several lines per reason, sent in turn, so nobody reads the same one twice
 * running. Rules for a new line: say what they get or who is waiting, use the real
 * number, never a guilt trip, and keep the title under 45 characters or phones cut it.
 */
import { followersShort, reelIdea } from './first-collab';
import { isSetupKey, SETUP } from './setup';

export interface NudgeText {
  title: string;
  body: string;
  /** A web path; the app translates it (lib/notification-link.ts). */
  link: string;
}

type Detail = Record<string, unknown>;
type Line = [title: string, body: string];

const COLLAB = '/dashboard/first-collab';
const instagram = (d: Detail) => (text(d.handle, 30) ? `@${text(d.handle, 30).replace(/^@/, '')}` : 'your Instagram');
const daysToVerify = (d: Detail) => (num(d.days_left) === 0 ? 'Last day to verify your Instagram' : `${plural(d.days_left, 'day')} left to verify your Instagram`);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const text = (v: unknown, max = 40) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};
const n = (v: unknown) => num(v).toLocaleString('en-IN');
const plural = (v: unknown, one: string, many = `${one}s`) => `${n(v)} ${num(v) === 1 ? one : many}`;

const REASONS: Record<string, { link: string | ((d: Detail) => string); lines: (d: Detail) => Line[] }> = {
  // ── The first collab ──────────────────────────────────────────────────
  collab_offered: {
    link: COLLAB,
    lines: (d) => [
      ['Your first collab is still open', 'One reel from you, Influnet Pro free for you.'],
      ['A reel idea for you', 'Your creator page in 20 seconds. Say yes and it is yours.'],
      [`${n(d.goal)} views to free Pro`, 'That is the goal for your reel. See how it works.'],
      ['Not sure about it? Ask us', 'Tap any question and read the answer right away.'],
      ['Learn how brand deals work', 'Your Influnet collab takes you through one, step by step.'],
      ['Influnet still wants to collab', `${num(d.followers) ? `You have ${followersShort(num(d.followers))} followers. ` : ''}One reel is all it takes.`],
      ['Pro is waiting for your reel', 'Unlimited campaign applications come with it.'],
    ],
  },
  collab_accepted: {
    link: COLLAB,
    lines: () => [
      ['Pick your reel idea', 'Three ideas are waiting. It takes a minute.'],
      ['You said yes. What will you film?', 'Pick an idea and a day, and we remind you.'],
      ['Your reel needs an idea', 'Use one of ours, or film it your way.'],
      ['One tap to plan your reel', 'Choose the day you will post.'],
    ],
  },
  collab_tomorrow: { link: COLLAB, lines: (d) => [['Tomorrow is reel day', reelIdea(d.idea as string)?.title ?? 'Your idea and the three musts are inside.']] },
  collab_today: { link: COLLAB, lines: () => [['Today is reel day', 'Your idea and the three musts are inside.'], ['Your reel goes up today', 'Tag @influnet and start with #ad.']] },
  collab_late: {
    link: COLLAB,
    lines: () => [
      ['Posted it? Send the link', 'We start counting as soon as you do.'],
      ['Want to move your reel day?', 'No problem. Pick a new day in one tap.'],
      ['Your reel is the last big step', 'Post it, paste the link, and watch the views.'],
    ],
  },
  collab_counting: {
    link: COLLAB,
    lines: (d) => [
      ['How is your reel doing?', 'Send a screenshot of your views and we update your goal.'],
      [`${plural(d.days_left, 'day')} left for your goal`, `The goal is ${n(d.goal)} views. Share the reel to your story.`],
      ['Give your reel a push', 'Sharing it to your story reaches people who missed it.'],
    ],
  },
  collab_final: { link: COLLAB, lines: () => [['Time to show your views', 'Send your final screenshot and see if Pro is yours.'], ['Your result is one screenshot away', 'Open your reel insights and send us the number.']] },

  // ── Someone is waiting ────────────────────────────────────────────────
  request: {
    link: (d) => (num(d.count) === 1 && d.id ? `/dashboard/requests?id=${d.id}` : '/dashboard/requests'),
    lines: (d) => {
      const brand = text(d.brand, 24) || 'A brand';
      return num(d.count) > 1
        ? [[`${n(d.count)} brands are waiting for you`, `${brand} was the last to ask.`], [`${n(d.count)} requests need an answer`, 'Quick replies get creators picked more often.']]
        : [[`${brand} wants to work with you`, 'See the request and answer it.'], [`${brand} is waiting for your reply`, 'Yes or no, a quick answer helps you both.']];
    },
  },
  turn: {
    link: (d) => (num(d.count) === 1 && d.id ? `/dashboard/projects/${d.id}` : '/dashboard/projects'),
    lines: (d) => (num(d.count) > 1
      ? [[`${n(d.count)} projects need you`, 'The next step in each one is yours.'], ['Your projects are waiting', `${n(d.count)} of them need your next step.`]]
      : [['Your move', `The next step in ${text(d.title) || 'your project'} is yours.`], ['Keep your project moving', `${text(d.title) || 'It'} is waiting for your step.`]]),
  },
  unread: { link: '/dashboard/messages', lines: (d) => [[`${plural(d.count, 'unread message')}`, 'Someone is waiting to hear from you.'], ['You have a reply to read', 'Open your messages and keep it going.']] },
  applicants: { link: '/dashboard/campaigns', lines: (d) => [[`${plural(d.count, 'creator')} applied`, `See who wants to join ${text(d.title) || 'your campaign'}.`], ['Creators are waiting to hear back', `${plural(d.count, 'application')} to look at.`]] },

  // ── Something to do today ─────────────────────────────────────────────
  streak: {
    link: '/dashboard/home',
    lines: (d) => [
      [`Keep your ${n(d.days)} days going`, 'Open Influnet today and your star is added.'],
      [`Day ${n(num(d.days) + 1)} is waiting`, `You have ${plural(d.stars, 'star')}. Collect one more today.`],
      ["Today's star is not collected yet", `${n(d.days)} days in a row so far.`],
    ],
  },
  star: {
    link: '/dashboard/home',
    lines: (d) => [
      ["Today's star is ready", num(d.stars) ? `You have ${plural(d.stars, 'star')}. Open the app to add one.` : 'Open the app to collect your first one.'],
      ['One tap, one star', 'Come back tomorrow too and start a streak.'],
      ['Start a new streak today', 'Open Influnet two days in a row to get going.'],
    ],
  },
  viewed: { link: '/dashboard/profile-viewers', lines: (d) => [[`${plural(d.count, 'person', 'people')} viewed your profile`, 'In the last three days. See who is looking.'], ['Your profile is getting looked at', `${plural(d.count, 'visitor')} in three days. Keep it fresh.`]] },
  campaigns: {
    link: '/dashboard/campaigns',
    lines: (d) => [
      [`${plural(d.count, 'campaign')} you can apply to`, 'Brands are choosing creators now.'],
      ['Find your next paid collab', `${plural(d.count, 'campaign is', 'campaigns are')} open to you.`],
      ['Apply to one campaign today', 'It takes about two minutes.'],
    ],
  },
  verify: {
    link: '/dashboard/verification',
    lines: (d) => (d.locked && d.flagged === true ? [
      ['Your account is flagged', `Verify ${instagram(d)}, or change it if it is not yours, to clear it.`],
      ['Is this your Instagram?', `${instagram(d)} is still not verified. Verify it or change it to your own.`],
    ] : d.locked && d.days_left != null ? [
      [daysToVerify(d), `Verify ${instagram(d)} so brands can find you. After that your account gets flagged.`],
      [daysToVerify(d), `Typed the wrong Instagram? You can change it, then verify.${d.stars ? ' You get 10 stars.' : ''}`],
      [daysToVerify(d), 'It takes about a minute, and it opens campaigns and requests for you.'],
    ] : d.locked ? [
      ['Brands cannot see you yet', 'Verify your Instagram and your profile opens up.'],
      ['One step before you can apply', 'Verify your Instagram. It takes about a minute.'],
      ['Verify to unlock campaigns', d.stars ? 'You also get 10 stars for it.' : 'Your link goes in your Instagram, and you are done.'],
    ] : [
      ['Verify your Instagram', d.stars ? 'It takes about a minute and gives you 10 stars.' : 'It takes about a minute. Brands look for it.'],
      ['Open your first collab', 'Creators with 10K followers or more get one when they verify.'],
      ['Let brands see your Instagram', 'It stays hidden on your profile until you verify it.'],
    ]),
  },
  setup: {
    link: (d) => `/dashboard/settings?setup=${isSetupKey(d.item) ? d.item : 'price'}`,
    lines: (d) => [
      [`${plural(d.count, 'thing')} left on your profile`, num(d.stars) ? `Finish and collect ${plural(d.stars, 'star')}.` : 'Finished profiles are easier for brands to say yes to.'],
      [isSetupKey(d.item) ? SETUP[d.item].title : 'Finish your profile', 'It takes less than a minute.'],
    ],
  },
  portfolio: {
    link: '/dashboard/profile',
    lines: (d) => [
      [num(d.count) ? 'Add one more work' : 'Add your first work', d.stars ? 'You get a star for each one, up to five.' : 'Brands look at past work first.'],
      ['Show brands your best reel', 'Paste its link and it is on your profile.'],
    ],
  },
};

export const NUDGE_REASONS = Object.keys(REASONS);

/** The line to send, or null for a reason this version does not know. */
export function nudgeText(reason: string, variant: number, detail: Detail | null): NudgeText | null {
  const r = REASONS[reason];
  if (!r) return null;
  const d = detail ?? {};
  const lines = r.lines(d);
  const [title, body] = lines[Math.abs(Math.trunc(variant)) % lines.length];
  return { title, body, link: typeof r.link === 'function' ? r.link(d) : r.link };
}
