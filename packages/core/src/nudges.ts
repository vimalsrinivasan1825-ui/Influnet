/**
 * Every reminder Influnet can send by itself: who gets it, why, what it says, where a
 * tap lands and when it stops. The database supplies the facts (`notify_people()`,
 * migration 285) and `pickNudge()` (nudge-pick.ts) chooses one per person.
 *
 * The words are templates, so the team can rewrite them in the console (Notifications).
 * Rules for a new line: say what they get or who is waiting, use the real number, never
 * a guilt trip, and keep the title under 45 characters or phones cut it.
 *
 * What Influnet is, in every line (the owner, 2026-12-31): a creator sends their Influnet
 * link to a brand that wants to work with them, the brand opens it and sends the request,
 * and the project is run here. Influnet does not hand out projects, so no line may hint
 * that brands or work are waiting unless a real request or campaign is there.
 *
 * A new reminder needs a row here, an option in `notify_people()` and its goal in
 * `nudge_goal_met()`. It stays off until someone turns it on in the console.
 */
import { followersShort, reelIdea, rewardLength } from './first-collab';
import { isSetupKey, SETUP } from './setup';
import type { ProjectAct } from './project-moment';

export interface NudgeText {
  title: string;
  body: string;
  /** A web path; the app translates it (lib/notification-link.ts). */
  link: string;
}

export type NudgeDetail = Record<string, unknown>;
export type NudgeLine = readonly [title: string, body: string];
/** `many` replaces `one` when more than one is waiting. */
export interface NudgeWords { one: readonly NudgeLine[]; many?: readonly NudgeLine[] }
export type NudgeAudience = 'creator' | 'brand' | 'both';
/** Which email choice covers it when it has to go by email. */
export type NudgeEmail = 'collab' | 'project' | 'message';

export interface NudgeMessage {
  key: string;
  name: string;
  audience: NudgeAudience;
  group: 'waiting' | 'steps' | 'work' | 'habit' | 'collab';
  /** 1 beats 2 beats 3. 1 and 2: someone or something real is waiting. */
  tier: 1 | 2 | 3;
  rank: number;
  /** Days between two of these to the same person. */
  every: number;
  /** How often about the same thing before it goes quiet. Left out: no fixed number. */
  times?: number;
  who: string;
  stops: string;
  opens: string;
  /** What counts as "it worked". */
  goal: string;
  /** Left out: never sent by email. */
  email?: NudgeEmail;
  link: string | ((d: NudgeDetail) => string);
  vars: (d: NudgeDetail) => Record<string, string>;
  words: NudgeWords;
  sample: NudgeDetail;
}

const COLLAB = '/dashboard/first-collab';
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const text = (v: unknown, max = 40) => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};
const n = (v: unknown) => num(v).toLocaleString('en-IN');
const plural = (v: unknown, one: string, many = `${one}s`) => `${n(v)} ${num(v) === 1 ? one : many}`;
const one = (d: NudgeDetail) => num(d.count) <= 1;

/** The next step of a project, in words that are safe on a lock screen: no amounts. */
const STEP: Partial<Record<ProjectAct, string>> = {
  agree: 'agree to the deal',
  change_deal: 'set the amount',
  answer_change: 'answer a change to the deal',
  pay: 'make the payment',
  confirm_payment: 'say if the payment arrived',
  sent_by_hand: 'say when it is sent',
  continue: 'confirm this step',
  finish: 'finish the project',
  write_plan: 'write the plan',
  approve_plan: 'look at the plan',
  shoot_done: 'say when the shoot is done',
  send_draft: 'send the draft',
  approve_draft: 'look at the draft',
  approve_final: 'give the final OK',
  send_work: 'add your work',
  approve_work: 'look at the work',
  decline_cancel: 'answer a request to cancel',
  agree_cancel: 'answer a request to cancel',
  agree_skip: 'answer a request to skip a step',
};
export const nudgeStep = (act: unknown) => STEP[act as ProjectAct] ?? 'take the next step';

const collab = (m: Pick<NudgeMessage, 'key' | 'name' | 'who' | 'words'> & Partial<NudgeMessage>): NudgeMessage => ({
  audience: 'creator', group: 'collab', tier: 1, rank: 2, every: 1,
  stops: 'When they take the step, or tap Not now for a day. Its own rhythm: every day at first, then every second day, then weekly.',
  opens: 'Their Influnet collab', goal: 'Took the next step of the collab',
  link: COLLAB, vars: () => ({}), sample: {}, ...m,
});

const LIST: NudgeMessage[] = [
  // ── Someone is waiting ────────────────────────────────────────────────
  {
    key: 'request', name: 'A brand is waiting for an answer', audience: 'creator', group: 'waiting', tier: 1, rank: 1, every: 2, times: 3,
    who: 'Creators with a request they have not answered for 3 hours or more.',
    stops: 'When they answer, or after 3 reminders about the same request.',
    opens: 'That request', goal: 'Answered a request', email: 'collab',
    link: (d) => (one(d) && d.id ? `/dashboard/requests?id=${d.id}` : '/dashboard/requests'),
    vars: (d) => ({ brand: text(d.brand, 24) || 'A brand', count: n(d.count) }),
    words: {
      one: [['{brand} wants to work with you', 'See the request and answer it.'], ['{brand} is waiting for your reply', 'Yes or no, a quick answer helps you both.']],
      many: [['{count} brands are waiting for you', '{brand} was the last to ask.'], ['{count} requests need an answer', 'Open each one and say yes or no.']],
    },
    sample: { count: 1, brand: 'Chai Co' },
  },
  {
    key: 'proposal', name: 'A deal is waiting for a yes', audience: 'both', group: 'waiting', tier: 1, rank: 3, every: 2, times: 3,
    who: 'Whoever was sent a deal 12 hours ago or more and has not answered it.',
    stops: 'When they answer, or after 3 reminders about the same deal.',
    opens: 'The chat with the deal', goal: 'Answered the deal', email: 'project',
    link: (d) => (d.conv ? `/dashboard/messages?conv=${d.conv}` : '/dashboard/messages'),
    vars: (d) => ({ person: text(d.person, 24) || 'Someone', title: text(d.title, 30) || 'your project' }),
    words: { one: [['{person} sent you a deal', 'Read the terms for {title} and answer.'], ['Your deal is waiting for a yes', '{person} can start on {title} once you agree.']] },
    sample: { person: 'Maya Rao', title: 'Diwali reel' },
  },
  {
    key: 'turn', name: 'Their step in a project', audience: 'both', group: 'waiting', tier: 2, rank: 1, every: 2, times: 3,
    who: 'Whoever has the next step in a running project, once it has been theirs for 12 hours (3 days for the plan and the shoot).',
    stops: 'When the step is done, or after 3 reminders about the same step.',
    opens: 'That project', goal: 'Did something in the project', email: 'project',
    link: (d) => (one(d) && d.id ? `/dashboard/projects/${d.id}` : '/dashboard/projects'),
    vars: (d) => ({ person: text(d.person, 22) || 'Your partner', title: text(d.title, 30) || 'your project', step: nudgeStep(d.act), count: n(d.count) }),
    words: {
      one: [['{person} is waiting for you', 'Next in {title}: {step}.'], ['Your next step is ready', '{title}: {step}.'], ['Keep your project moving', '{person} can carry on once you {step}.']],
      many: [['{count} projects need you', 'Start with {title}: {step}.'], ['Your projects are waiting', '{count} of them need your next step.']],
    },
    sample: { count: 1, person: 'Chai Co', title: 'Diwali reel', act: 'send_draft' },
  },
  {
    key: 'unread', name: 'Unread messages', audience: 'both', group: 'waiting', tier: 2, rank: 2, every: 2, times: 2,
    who: 'Anyone with a chat message they have not read for 3 hours, from the last 14 days.',
    stops: 'When they read it, or after 2 reminders about the same message.',
    opens: 'Messages', goal: 'Read their messages', email: 'message',
    link: '/dashboard/messages',
    vars: (d) => ({ messages: plural(d.count, 'unread message') }),
    words: { one: [['{messages}', 'Someone is waiting to hear from you.'], ['You have a reply to read', 'Open your messages and keep it going.']] },
    sample: { count: 2 },
  },
  {
    key: 'applicants', name: 'Creators applied', audience: 'brand', group: 'waiting', tier: 2, rank: 3, every: 2, times: 3,
    who: 'Brands with applications nobody has answered, from the last 14 days.',
    stops: 'When they answer, or after 3 reminders with no new application.',
    opens: 'The campaign, or the list if there are several', goal: 'Answered an application', email: 'collab',
    link: (d) => (num(d.campaigns) === 1 && d.id ? `/dashboard/campaigns/${d.id}` : '/dashboard/campaigns'),
    vars: (d) => ({ creators: plural(d.count, 'creator'), applications: plural(d.count, 'application'), title: text(d.title, 30) || 'your campaign' }),
    words: { one: [['{creators} applied', 'See who wants to join {title}.'], ['Creators are waiting to hear back', '{applications} to look at.']] },
    sample: { count: 4, title: 'Diwali reels' },
  },
  {
    key: 'said_yes', name: 'A creator said yes, no project yet', audience: 'brand', group: 'waiting', tier: 2, rank: 4, every: 3, times: 2,
    who: 'Brands whose request was accepted 2 days ago or more, with no deal sent since.',
    stops: 'When they send a deal, after 2 reminders, or after 30 days.',
    opens: 'The chat with that creator', goal: 'Sent the creator a deal', email: 'collab',
    link: (d) => (d.conv ? `/dashboard/messages?conv=${d.conv}` : '/dashboard/messages'),
    vars: (d) => ({ person: text(d.person, 20) || 'The creator' }),
    words: { one: [['{person} said yes', 'Agree the work and the date, and start the project.'], ['Ready to start with {person}?', 'Send the deal from your chat. It takes a minute.']] },
    sample: { person: 'Maya Rao' },
  },

  // ── The Influnet collab ───────────────────────────────────────────────
  collab({
    key: 'collab_offered', name: 'Collab offered', who: 'Creators who have not answered the Influnet collab.',
    vars: (d) => ({ goal: n(d.goal), prize: num(d.months) ? `Influnet Pro free for ${rewardLength(num(d.months))}` : 'Influnet Pro free', followers: num(d.followers) ? `You have ${followersShort(num(d.followers))} followers. ` : '' }),
    words: { one: [
      ['Your first collab is still open', 'One reel from you. {prize} if it reaches the goal.'],
      ['A reel idea for you', 'Your creator page in 20 seconds. Say yes and it is yours.'],
      ['{goal} views to free Pro', 'That is the goal for your reel. See how it works.'],
      ['Questions about your collab?', 'Tap one and read the answer right away.'],
      ['Learn how brand deals work', 'Your Influnet collab takes you through one, step by step.'],
      ['Influnet still wants to collab', '{followers}One reel is all it takes.'],
      ['Your reel can earn you Pro', '{prize}, once it reaches {goal} views.'],
    ] },
    sample: { goal: 5000, followers: 14_200, months: 12 },
  }),
  collab({
    key: 'collab_accepted', name: 'Said yes, no idea picked', who: 'Creators who said yes and have not picked an idea.',
    words: { one: [
      ['Pick your reel idea', 'Three ideas are waiting. It takes a minute.'],
      ['You said yes. What will you film?', 'Pick an idea and a day, and we remind you.'],
      ['Your reel needs an idea', 'Use one of ours, or film it your way.'],
      ['One tap to plan your reel', 'Choose the day you will post.'],
    ] },
  }),
  collab({
    key: 'collab_tomorrow', name: 'Reel day is tomorrow', who: 'Creators the day before the day they picked.',
    vars: (d) => ({ idea: reelIdea(d.idea as string)?.title ?? 'Your idea and the three musts are inside.' }),
    words: { one: [['Tomorrow is reel day', '{idea}']] }, sample: { idea: 'day' },
  }),
  collab({
    key: 'collab_today', name: 'Reel day is today', who: 'Creators on the day they picked.',
    words: { one: [['Today is reel day', 'Your idea and the three musts are inside.'], ['Your reel goes up today', 'Tag @influnet and start with #ad.']] },
  }),
  collab({
    key: 'collab_late', name: 'Reel day has passed', who: 'Creators whose day has passed with no link sent.',
    words: { one: [
      ['Posted it? Send the link', 'We start counting as soon as you do.'],
      ['Want to move your reel day?', 'No problem. Pick a new day in one tap.'],
      ['Your reel is the last big step', 'Post it, paste the link, and watch the views.'],
    ] },
  }),
  collab({
    key: 'collab_counting', name: 'Views are counting', who: 'Creators whose reel is up, every third day.',
    vars: (d) => ({ days: plural(d.days_left, 'day'), goal: n(d.goal) }),
    words: { one: [
      ['How is your reel doing?', 'Send a screenshot of your views and we update your goal.'],
      ['{days} left for your goal', 'The goal is {goal} views. Share the reel to your story.'],
      ['Give your reel a push', 'Sharing it to your story reaches people who missed it.'],
    ] },
    sample: { days_left: 6, goal: 5000 },
  }),
  collab({
    key: 'collab_final', name: 'Final screenshot needed', who: 'Creators whose counting days are over.',
    words: { one: [['Time to show your views', 'Send your final screenshot and see if Pro is yours.'], ['Your result is one screenshot away', 'Open your reel insights and send us the number.']] },
  }),

  // ── Steps that open Influnet up ───────────────────────────────────────
  {
    key: 'verify_deadline', name: 'Days left to verify Instagram', audience: 'creator', group: 'steps', tier: 2, rank: 0, every: 1,
    who: 'New creators who have not proven their Instagram, until their last day.',
    stops: 'When they verify, or when the last day has passed.',
    opens: 'Verification', goal: 'Verified their Instagram', email: 'collab',
    link: '/dashboard/verification',
    vars: (d) => ({
      left: num(d.days_left) === 0 ? 'Last day' : `${plural(d.days_left, 'day')} left`,
      handle: handle(d), stars: d.stars ? ' You get 10 stars.' : '',
    }),
    words: { one: [
      ['{left} to verify your Instagram', 'Brands who open your link will see {handle} is really you. After that day your account gets flagged.'],
      ['{left} to verify your Instagram', 'Typed the wrong Instagram? You can change it, then verify.{stars}'],
      ['{left} to verify your Instagram', 'It takes about a minute. Then you can accept requests and apply to campaigns.'],
    ] },
    sample: { days_left: 3, handle: 'neha', stars: true },
  },
  {
    key: 'verify_flagged', name: 'Account is flagged', audience: 'creator', group: 'steps', tier: 2, rank: 5, every: 4, times: 5,
    who: 'New creators whose last day to verify has passed.',
    stops: 'When they verify, or after 5 reminders.',
    opens: 'Verification', goal: 'Verified their Instagram', email: 'collab',
    link: '/dashboard/verification',
    vars: (d) => ({ handle: handle(d) }),
    words: { one: [
      ['Your account is flagged', 'Verify {handle}, or change it if it is not yours, to clear it.'],
      ['Is this your Instagram?', '{handle} is still not verified. Verify it or change it to your own.'],
    ] },
    sample: { handle: 'neha' },
  },
  {
    key: 'verify', name: 'Verify your Instagram', audience: 'creator', group: 'steps', tier: 3, rank: 4, every: 5, times: 6,
    who: 'Creators with an Instagram that is not proven yet and no deadline.',
    stops: 'When they verify, or after 6 reminders in two months.',
    opens: 'Verification', goal: 'Verified their Instagram',
    link: '/dashboard/verification',
    vars: (d) => ({ stars: d.stars ? 'It takes about a minute and gives you 10 stars.' : 'It takes about a minute. Brands who open your link see it is really you.' }),
    words: { one: [
      ['Verify your Instagram', '{stars}'],
      ['Before you send your link to a brand', 'Verify your Instagram, so they know the page is yours.'],
      ['Show your Instagram on your page', 'It stays hidden there until you verify it.'],
    ] },
    sample: { stars: true },
  },
  {
    key: 'setup', name: 'Finish your profile', audience: 'creator', group: 'steps', tier: 3, rank: 2, every: 3, times: 2,
    who: 'Creators with something still missing on their profile.',
    stops: 'When it is filled in, or after 2 reminders about the same thing.',
    opens: 'The one thing to fill in', goal: 'Filled in something on their profile',
    link: (d) => `/dashboard/settings?setup=${isSetupKey(d.item) ? d.item : 'price'}`,
    vars: (d) => ({
      things: plural(d.count, 'thing'), item: isSetupKey(d.item) ? SETUP[d.item].title : 'Finish your profile',
      stars: num(d.stars) ? `Finish and collect ${plural(d.stars, 'star')}.` : 'This is what a brand sees when it opens your link.',
    }),
    words: { one: [['{things} left on your profile', '{stars}'], ['{item}', 'It takes less than a minute.']] },
    sample: { count: 3, item: 'price', stars: 13 },
  },
  {
    key: 'portfolio', name: 'Add past work', audience: 'creator', group: 'steps', tier: 3, rank: 5, every: 6, times: 3,
    who: 'Creators with fewer than 5 pieces of past work.',
    stops: 'When they have 5, or after 3 reminders with nothing added.',
    opens: 'Add past work', goal: 'Added a piece of work',
    link: '/dashboard/settings?add=work',
    vars: (d) => ({ what: num(d.count) ? 'Add one more work' : 'Add your first work', why: d.stars ? 'You get a star for each one, up to five.' : 'A brand sees it when it opens your link.' }),
    words: { one: [['{what}', '{why}'], ['Show brands your best reel', 'Paste its link and it is on your profile.']] },
    sample: { count: 0 },
  },
  {
    key: 'share_link', name: 'Send your link to a brand', audience: 'creator', group: 'steps', tier: 3, rank: 3, every: 7, times: 4,
    who: 'Creators with a verified Instagram that no brand has sent a request yet.',
    stops: 'When a first request arrives, or after 4 reminders.',
    opens: 'Their profile, where the link is copied', goal: 'A brand sent them a request',
    link: '/dashboard/profile',
    vars: () => ({}),
    words: { one: [
      ['Next time a brand messages you', 'Send them your Influnet link. They sign up there and send you the request.'],
      ['Your Influnet link is ready to send', 'Copy it from your profile and paste it in your reply to a brand.'],
      ['Run your brand deals in one place', 'Agreement, chat, work and payment. It starts with the link you send.'],
      ['One link that shows your work', 'Your numbers and past work, for any brand you talk to.'],
    ] },
    sample: {},
  },
  {
    key: 'first_campaign', name: 'Start a first campaign', audience: 'brand', group: 'steps', tier: 3, rank: 3, every: 7, times: 3,
    who: 'Approved brands that joined 2 days ago or more and never made a campaign or sent a request.',
    stops: 'When they do either, or after 3 reminders.',
    opens: 'New campaign', goal: 'Made a campaign or sent a request',
    link: '/dashboard/campaigns/new',
    vars: () => ({}),
    words: { one: [['Tell creators what you need', 'Post a campaign and creators can apply to it.'], ['Your first campaign takes 5 minutes', 'Say what you want made and who it is for.']] },
    sample: {},
  },
  {
    key: 'draft_campaign', name: 'A campaign is still a draft', audience: 'brand', group: 'steps', tier: 3, rank: 2, every: 3, times: 2,
    who: 'Approved brands with a draft untouched for 2 days or more.',
    stops: 'When it is published or removed, or after 2 reminders.',
    opens: 'That draft', goal: 'Published the campaign',
    link: (d) => (d.id ? `/dashboard/campaigns/${d.id}` : '/dashboard/campaigns'),
    vars: (d) => ({ title: text(d.title, 30) || 'Your campaign' }),
    words: { one: [['Your campaign is still a draft', '{title} is saved. Creators see it once you publish.'], ['Ready to publish?', '{title} is almost there. Look it over once more.']] },
    sample: { title: 'Diwali reels' },
  },

  // ── New work ──────────────────────────────────────────────────────────
  {
    key: 'campaign_closing', name: 'A campaign is about to close', audience: 'creator', group: 'work', tier: 2, rank: 6, every: 2, times: 1,
    who: 'Creators who can apply, with a campaign they saved, or that fits their niche and followers, closing within 2 days.',
    stops: 'After one reminder per campaign, or once they apply.',
    opens: 'That campaign', goal: 'Applied to a campaign',
    link: (d) => (d.id ? `/dashboard/campaigns/${d.id}` : '/dashboard/campaigns'),
    vars: (d) => ({ brand: text(d.brand, 22) || 'A brand', title: text(d.title, 34) || 'This campaign', when: num(d.days_left) <= 0 ? 'today' : num(d.days_left) === 1 ? 'tomorrow' : `in ${n(d.days_left)} days` }),
    words: { one: [['Closing {when}', '{title} by {brand}. Apply before it ends.'], ['Last chance to apply', '{title} closes {when}.']] },
    sample: { brand: 'Chai Co', title: 'Diwali reels', days_left: 1 },
  },
  {
    key: 'campaign_match', name: 'A new campaign that fits', audience: 'creator', group: 'work', tier: 3, rank: 0, every: 2, times: 1,
    who: 'Creators who can apply, when a campaign from the last 7 days fits their niche and followers.',
    stops: 'After one reminder per campaign, or once they apply.',
    opens: 'That campaign', goal: 'Applied to a campaign',
    link: (d) => (d.id ? `/dashboard/campaigns/${d.id}` : '/dashboard/campaigns'),
    vars: (d) => ({ brand: text(d.brand, 20) || 'A brand', title: text(d.title, 34) || 'A new campaign', topic: text(d.topic, 14) || 'your kind of' }),
    words: { one: [['{brand} is looking for creators', '{title}. It fits your profile.'], ['New {topic} campaign for you', '{title} by {brand}.']] },
    sample: { brand: 'Chai Co', title: 'Diwali reels', topic: 'food' },
  },
  {
    key: 'campaigns', name: 'Campaigns are open', audience: 'creator', group: 'work', tier: 3, rank: 3, every: 4,
    who: 'Creators who can apply, when live campaigns are open to them.',
    stops: 'When they have applied to all of them. It also slows down when ignored.',
    opens: 'Campaigns', goal: 'Applied to a campaign',
    link: '/dashboard/campaigns',
    vars: (d) => ({ campaigns: plural(d.count, 'campaign'), are: plural(d.count, 'campaign is', 'campaigns are') }),
    words: { one: [['{campaigns} you can apply to', 'They are open now. See if one suits you.'], ['See the open campaigns', '{are} open to you.'], ['Apply to one campaign today', 'It takes about two minutes.']] },
    sample: { count: 6 },
  },
  {
    key: 'viewed', name: 'People looked at their profile', audience: 'creator', group: 'work', tier: 3, rank: 2, every: 3,
    who: 'Creators whose profile was opened in the last 3 days.',
    stops: 'When nobody new has looked.',
    opens: 'Who viewed their profile', goal: 'Opened Influnet',
    link: '/dashboard/profile-viewers',
    vars: (d) => ({ people: plural(d.count, 'person', 'people'), visitors: plural(d.count, 'visitor') }),
    words: { one: [['{people} viewed your profile', 'In the last three days. See who is looking.'], ['Your profile is getting looked at', '{visitors} in three days. Keep it fresh.']] },
    sample: { count: 5 },
  },
  {
    key: 'quiet_campaign', name: 'A campaign has no applications', audience: 'brand', group: 'work', tier: 3, rank: 1, every: 4, times: 2,
    who: 'Brands with a campaign live for 3 days or more and nobody applied.',
    stops: 'When someone applies, it closes, or after 2 reminders.',
    opens: 'That campaign', goal: 'Changed the campaign or sent a request',
    link: (d) => (d.id ? `/dashboard/campaigns/${d.id}` : '/dashboard/campaigns'),
    vars: (d) => ({ title: text(d.title, 30) || 'Your campaign' }),
    words: { one: [['No applications yet', '{title}: try a wider follower range or a clearer budget.'], ['Ask creators yourself', '{title} is live. Send a request to someone you like.']] },
    sample: { title: 'Diwali reels' },
  },
  {
    key: 'saved_creators', name: 'Saved a creator, never asked', audience: 'brand', group: 'work', tier: 3, rank: 3, every: 5, times: 2,
    who: 'Brands that saved a creator 2 days ago or more and have not sent a request.',
    stops: 'When they send one, or after 2 reminders.',
    opens: 'Find creators', goal: 'Sent a request',
    link: '/dashboard/find-creator',
    vars: (d) => ({ person: text(d.person, 20) || 'A creator you like' }),
    words: { one: [['{person} is on your list', 'Send a request and see if they are free.'], ['Still thinking about {person}?', 'Ask them. A request takes a minute to write.']] },
    sample: { person: 'Maya Rao' },
  },
  {
    key: 'looked_creators', name: 'Looked at creators, never asked', audience: 'brand', group: 'work', tier: 3, rank: 4, every: 5, times: 2,
    who: 'Brands that opened 2 or more creator profiles this week and sent no request since.',
    stops: 'When they send one, or after 2 reminders.',
    opens: 'Find creators', goal: 'Sent a request',
    link: '/dashboard/find-creator',
    vars: (d) => ({ creators: plural(d.count, 'creator') }),
    words: { one: [['Found someone you like?', 'You looked at {creators} this week. Send one a request.'], ['Your next creator is a message away', 'A request takes a minute to write.']] },
    sample: { count: 4 },
  },

  {
    key: 'one_place', name: 'Run your own deals here', audience: 'creator', group: 'steps', tier: 3, rank: 1, every: 5, times: 8,
    who: 'Creators who can take a request and have no project running.',
    stops: 'While a project is running, or after 8 reminders in two months.',
    opens: 'Their profile, where the link is copied', goal: 'A brand sent them a request',
    link: '/dashboard/profile',
    vars: () => ({}),
    words: { one: [
      ['Got a brand in your DMs?', 'Send them your Influnet link. Price, work and payment stay in one place.'],
      ['Agree the price before you shoot', 'Run the deal here, and both of you say yes to the amount first.'],
      ['Know what is paid and what is not', 'Run your next deal on Influnet and follow every payment.'],
      ['A deal deserves more than a DM', 'Terms, drafts and payment, step by step. It starts with your link.'],
      ['Finish a deal, get a rating', 'Run it here and the brand can rate you. The next one sees it on your page.'],
    ] },
    sample: {},
  },

  // ── Coming back ───────────────────────────────────────────────────────
  {
    key: 'morning', name: 'Good morning, and one thing for today', audience: 'both', group: 'habit', tier: 3, rank: 0.5, every: 2,
    who: 'Anyone whose usual first hour is before noon, in that hour, when there is something small to do.',
    stops: 'When they have been here, or there is nothing to do. Every second morning at most.',
    opens: 'The thing it is about', goal: 'Opened Influnet',
    link: (d) => {
      const m = nudgeMessage(text(d.plan));
      return !m ? '/dashboard/home' : typeof m.link === 'function' ? m.link((d.about ?? {}) as NudgeDetail) : m.link;
    },
    vars: (d) => ({ name: firstName(d.name), today: morningPlan(text(d.plan), (d.about ?? {}) as NudgeDetail) ?? 'Open Influnet and see where you are.' }),
    words: { one: [
      ['Good morning{name}', '{today}'],
      ['One thing for today{name}', '{today}'],
      ['Start your day with this{name}', '{today}'],
      ['Morning{name}. Two minutes?', '{today}'],
    ] },
    sample: { name: 'Maya Rao', plan: 'portfolio', about: { count: 2 } },
  },
  {
    key: 'streak_tonight', name: 'The streak ends tonight', audience: 'creator', group: 'habit', tier: 2, rank: 7, every: 1,
    who: 'Creators on a run of 2 days or more who let the first reminder pass and have not been here by their evening.',
    stops: 'When they open Influnet, or the run ends.',
    opens: 'Home', goal: 'Opened Influnet',
    link: '/dashboard/home',
    vars: (d) => ({ days: n(d.days) }),
    words: { one: [
      ['Your {days} day streak ends tonight', 'One tap keeps it going.'],
      ['{days} days in a row. Not today?', 'There is still time. Open Influnet before midnight.'],
      ['Still time to save your streak', 'You are {days} days in. Open Influnet today to keep it.'],
    ] },
    sample: { days: 6 },
  },
  {
    key: 'away', name: 'Been away for a few days', audience: 'creator', group: 'habit', tier: 3, rank: 0, every: 3, times: 6,
    who: 'Creators who have not opened Influnet for 3 days or more.',
    stops: 'When they come back, or after 6 reminders in two months.',
    opens: 'Who viewed their profile when several people did, or Home', goal: 'Opened Influnet',
    link: (d) => (num(d.count) > 1 ? '/dashboard/profile-viewers' : '/dashboard/home'),
    vars: (d) => ({ days: plural(d.days, 'day'), people: plural(d.count, 'person', 'people') }),
    words: {
      one: [
        ['{days} since you were here', 'Take two minutes and see if your page still shows your best work.'],
        ['Posted something good lately?', 'Add it to your Influnet page, so the next brand you talk to sees it.'],
        ['Did your price change?', 'Check what your page says before you send it to a brand.'],
      ],
      many: [
        ['{people} saw your page', 'That was while you were away. See who looked.'],
        ['While you were away', '{people} opened your page. Is it up to date?'],
      ],
    },
    sample: { days: 4, count: 0 },
  },
  {
    key: 'quieter', name: 'We will send fewer', audience: 'both', group: 'habit', tier: 2, rank: 8, every: 30,
    who: 'Anyone who ignored reminders on 10 days in a row. Said once, and from then on it is true.',
    stops: 'After one. When they come back, everything starts again.',
    opens: 'Home', goal: 'Opened Influnet',
    link: '/dashboard/home',
    vars: () => ({}),
    words: { one: [
      ['These reminders are not helping', 'So we will send fewer. Open Influnet any time and carry on where you left off.'],
      ['We will be quieter from now on', 'Want them back? Open Influnet and we start again.'],
    ] },
    sample: {},
  },
  {
    key: 'streak', name: 'Keep the streak', audience: 'creator', group: 'habit', tier: 3, rank: 1, every: 2,
    who: 'Creators on a run of 2 days or more who have not opened Influnet today.',
    stops: 'When they open it today, or the run ends.',
    opens: 'Home', goal: 'Opened Influnet',
    link: '/dashboard/home',
    vars: (d) => ({ days: n(d.days), next: n(num(d.days) + 1), stars: plural(d.stars, 'star') }),
    words: { one: [['Keep your {days} days going', 'Open Influnet today and your star is added.'], ['Day {next} is waiting', 'You have {stars}. Collect one more today.'], ["Today's star is not collected yet", '{days} days in a row so far.']] },
    sample: { days: 4, stars: 32 },
  },
  {
    key: 'star', name: "Today's star", audience: 'creator', group: 'habit', tier: 3, rank: 1, every: 4,
    who: 'Creators with no run going who have not opened Influnet today.',
    stops: 'When they open it today. It also slows down when ignored.',
    opens: 'Home', goal: 'Opened Influnet',
    link: '/dashboard/home',
    vars: (d) => ({ have: num(d.stars) ? `You have ${plural(d.stars, 'star')}. Open the app to add one.` : 'Open the app to collect your first one.' }),
    words: { one: [["Today's star is ready", '{have}'], ['One tap, one star', 'Come back tomorrow too and start a streak.'], ['Start a new streak today', 'Open Influnet two days in a row to get going.']] },
    sample: { stars: 12 },
  },
  {
    key: 'rate', name: 'Rate a finished project', audience: 'both', group: 'habit', tier: 3, rank: 3, every: 3, times: 2,
    who: 'Both sides of a project finished 1 to 14 days ago that they have not rated.',
    stops: 'When they rate it, after 2 reminders, or after 14 days.',
    opens: 'That project', goal: 'Rated the project',
    link: (d) => (d.id ? `/dashboard/projects/${d.id}` : '/dashboard/projects'),
    vars: (d) => ({ person: text(d.person, 20) || 'your partner', title: text(d.title, 30) || 'your project' }),
    words: { one: [['How was working with {person}?', 'Rate {title}. It takes a few seconds.'], ['Leave {person} a rating', 'It helps others choose, and they can rate you too.']] },
    sample: { person: 'Maya Rao', title: 'Diwali reel' },
  },
];

/** ", Maya", or nothing when the name would not read well on a lock screen. */
function firstName(name: unknown) {
  const first = text(name, 60).split(' ')[0] ?? '';
  return /^[\p{L}\p{M}]{2,14}$/u.test(first) ? `, ${first.charAt(0).toUpperCase()}${first.slice(1)}` : '';
}

const DM = 'Talking to a brand in your DMs? Send your Influnet link and run the deal here.';
const PLAN: Record<string, (d: NudgeDetail) => string> = {
  setup: (d) => `Finish your profile: ${isSetupKey(d.item) ? SETUP[d.item].short.toLowerCase() : 'one small thing'}. A stronger page helps every brand you send it to.`,
  portfolio: (d) => `Add ${num(d.count) ? 'one more piece' : 'a first piece'} of past work. A brand who opens your link sees it first.`,
  verify: () => 'Verify your Instagram. It takes about a minute, and brands see the page is really yours.',
  share_link: () => DM,
  one_place: () => DM,
  viewed: (d) => `${plural(d.count, 'person', 'people')} opened your page in the last three days. See who.`,
  campaigns: (d) => `${plural(d.count, 'campaign is', 'campaigns are')} open to you. See if one suits you.`,
  streak: (d) => `Make it ${n(num(d.days) + 1)} days in a row. One tap does it.`,
  star: () => "Collect today's star. One tap does it.",
  draft_campaign: (d) => `${text(d.title, 30) || 'Your campaign'} is still a draft. Publish it when it is ready.`,
  quiet_campaign: (d) => `Nobody applied to ${text(d.title, 30) || 'your campaign'} yet. Send a request to a creator you like.`,
  first_campaign: () => 'Tell creators what you need. A first campaign takes about 5 minutes.',
  saved_creators: (d) => `You saved ${text(d.person, 20) || 'a creator'}. Send a request and see if they are free.`,
  looked_creators: (d) => `You looked at ${plural(d.count, 'creator')} this week. Send one a request.`,
};
/** One small thing for this morning, or null when it is not a morning kind of thing. */
export const morningPlan = (reason: string, d: NudgeDetail): string | null => PLAN[reason]?.(d) ?? null;

function handle(d: NudgeDetail) {
  const h = text(d.handle, 30).replace(/^@/, '');
  return h ? `@${h}` : 'your Instagram';
}

export const NUDGE_MESSAGES: readonly NudgeMessage[] = LIST;
const BY_KEY = new Map(LIST.map((m) => [m.key, m]));
export const nudgeMessage = (key: string): NudgeMessage | null => BY_KEY.get(key) ?? null;
export const NUDGE_REASONS = LIST.map((m) => m.key);

/** {placeholders} a line of this message may use. */
export const nudgePlaceholders = (key: string): string[] => Object.keys(BY_KEY.get(key)?.vars({}) ?? {});

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '').replace(/ {2,}/g, ' ').trim();

/** The line to send, or null for a reason this version does not know. `words` are the team's own. */
export function nudgeText(reason: string, variant: number, detail: NudgeDetail | null, words?: NudgeWords | null): NudgeText | null {
  const m = BY_KEY.get(reason);
  if (!m) return null;
  const d = detail ?? {};
  const use = words?.one?.length ? words : m.words;
  const lines = num(d.count) > 1 && use.many?.length ? use.many : use.one;
  const [title, body] = lines[Math.abs(Math.trunc(variant)) % lines.length];
  const vars = m.vars(d);
  const filled = fill(title, vars);
  return {
    title: filled.charAt(0).toUpperCase() + filled.slice(1),
    body: fill(body, vars),
    link: typeof m.link === 'function' ? m.link(d) : m.link,
  };
}

export const NUDGE_TITLE_MAX = 45;
export const NUDGE_BODY_MAX = 140;

/** What is wrong with words the team typed, in one sentence, or null. */
export function nudgeWordsProblem(key: string, words: NudgeWords): string | null {
  const m = BY_KEY.get(key);
  if (!m) return 'This message does not exist.';
  const known = nudgePlaceholders(key);
  for (const [set, lines] of [['one', words.one], ['many', words.many ?? []]] as const) {
    if (set === 'one' && !lines.length) return 'Keep at least one version.';
    if (set === 'many' && lines.length && !m.words.many) return 'This message has no version for several.';
    if (lines.length > 8) return 'Keep it to 8 versions.';
    for (const [title, body] of lines) {
      if (!title.trim() || !body.trim()) return 'Every version needs a title and a text.';
      const odd = [...`${title} ${body}`.matchAll(/\{(\w*)\}?/g)].find((x) => !known.includes(x[1]) || !x[0].endsWith('}'));
      if (odd) return known.length ? `${odd[0]} is not something we can fill in. Use ${known.map((k) => `{${k}}`).join(', ')}.` : 'This message has no details to fill in, so leave out { }.';
      const t = nudgeText(key, 0, { ...m.sample, ...(set === 'many' ? { count: 3 } : {}) }, { one: [[title, body]], many: [[title, body]] })!;
      if (t.title.length > NUDGE_TITLE_MAX) return `"${t.title}" is too long. Phones cut a title after ${NUDGE_TITLE_MAX} characters.`;
      if (t.body.length > NUDGE_BODY_MAX) return `Keep the text under ${NUDGE_BODY_MAX} characters.`;
    }
  }
  return null;
}
