/**
 * Home's search: "What do you want to do?" (owner, 2026-12-30).
 *
 * It finds places in the app and answers common questions from this fixed list.
 * It never finds people: looking up a creator is app/search.tsx, for brands only.
 * Words are matched here, on the phone. No server and no AI, so it is instant.
 *
 * To teach it something, add a question or a word below. Every `to` is a key of
 * HELP_PLACES, and every href there is a real screen of the mobile app.
 * Written for creators; a brand needs a list of its own.
 */
export interface HelpPlace {
  title: string;
  /** Where it lives, so they can find it without the search next time. */
  where: string;
  /** More words people use for it. */
  words: string;
  href: string;
}

export const HELP_PLACES = {
  page: { title: 'Your page', where: 'What brands see', words: 'public profile link bio website url preview share', href: '/profile' },
  views: { title: 'Link views', where: 'Home', words: 'views visitors seen viewed opened stats analytics', href: '/insights?show=profile' },
  taps: { title: 'Link taps', where: 'Home', words: 'taps clicks links stats', href: '/insights?show=visitors' },
  socials: { title: 'Social accounts', where: 'Settings', words: 'social youtube facebook threads linkedin twitter connect platform channel followers', href: '/social-accounts' },
  instagram: { title: 'Instagram', where: 'Settings', words: 'instagram handle username verify change wrong badge', href: '/verification' },
  projects: { title: 'Projects', where: 'Bottom bar', words: 'project deal stage draft approve upload send step', href: '/projects' },
  done: { title: 'Finished projects', where: 'Projects', words: 'finished completed old past deleted restore cancelled', href: '/projects/finished' },
  how: { title: 'How Influnet works', where: 'Home', words: 'influnet about explain deal bring brand', href: '/how-it-works' },
  requests: { title: 'Requests', where: 'Bottom bar', words: 'request brand offer accept decline hold reply invite', href: '/requests' },
  messages: { title: 'Messages', where: 'Bottom bar', words: 'message chat inbox talk reply proposal', href: '/messages' },
  earned: { title: 'Earnings', where: 'Home', words: 'earning earned money payment income paid pending due', href: '/insights?show=money' },
  campaigns: { title: 'Campaigns', where: 'Bottom bar', words: 'campaign apply find work open', href: '/campaigns' },
  edit: { title: 'Edit profile', where: 'Settings', words: 'edit profile name photo bio phone gst headline link username', href: '/edit-profile' },
  links: { title: 'Your links', where: 'Settings', words: 'link links shop store blog podcast course website linktree url add', href: '/links' },
  bioLine: { title: 'Instagram bio', where: 'Home', words: 'bio line text dm dms', href: '/bio-line' },
  price: { title: 'Your price', where: 'Your profile', words: 'price negotiable fixed budget', href: '/setup/price' },
  work: { title: 'What you create', where: 'Your profile', words: 'niche topic category format content reel', href: '/setup/work' },
  place: { title: 'Your city', where: 'Your profile', words: 'city state address where live', href: '/setup/place' },
  languages: { title: 'Languages', where: 'Your profile', words: 'language speak tamil hindi english telugu', href: '/setup/languages' },
  design: { title: 'Page designs', where: 'Settings', words: 'design style layout colour color template', href: '/page-designs' },
  portfolio: { title: 'Portfolio', where: 'Side menu', words: 'portfolio past reel video example sample', href: '/portfolio' },
  reminders: { title: 'Reminders', where: 'Side menu', words: 'reminder shoot date calendar alarm schedule', href: '/reminders' },
  contacts: { title: 'Contacts', where: 'Side menu', words: 'contact client phone number save', href: '/contacts' },
  level: { title: 'Level and stars', where: 'Star at the top', words: 'star level badge points reward debut rank', href: '/level' },
  pro: { title: 'Influnet Pro', where: 'Side menu', words: 'pro plan billing renew cancel', href: '/billing' },
  notify: { title: 'Notifications', where: 'Settings', words: 'notification sound push alert stop reminder', href: '/notification-settings' },
  email: { title: 'Email', where: 'Settings', words: 'email mail newsletter unsubscribe stop', href: '/email-preferences' },
  devices: { title: 'Devices', where: 'Settings', words: 'device phone login signed signout security', href: '/devices' },
  blocked: { title: 'Blocked accounts', where: 'Settings', words: 'block blocked unblock spam', href: '/blocked-accounts' },
  activity: { title: 'My activity', where: 'Settings', words: 'activity history log happened', href: '/activity' },
  settings: { title: 'Settings', where: 'Side menu', words: 'setting option privacy preference switch account delete signout', href: '/settings' },
  guides: { title: 'How things work', where: 'Settings', words: 'guide help tutorial video learn walkthrough', href: '/guides' },
  support: { title: 'Influnet Support', where: 'Settings', words: 'support help team contact chat problem issue broken bug call human', href: '/support' },
  feedback: { title: 'Send feedback', where: 'Settings', words: 'feedback idea suggest suggestion', href: '/feedback' },
  legal: { title: 'Legal', where: 'Settings', words: 'legal terms privacy refund policy', href: '/legal' },
} as const satisfies Record<string, HelpPlace>;

export type HelpPlaceKey = keyof typeof HELP_PLACES;

export const HELP_TOPICS = ['Getting paid', 'Brands', 'My page', 'Verifying', 'Projects', 'My account'] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];

export interface HelpQuestion {
  key: string;
  topic: HelpTopic;
  ask: string;
  words: string;
  steps: string[];
  to: HelpPlaceKey;
}

export const HELP_QUESTIONS: HelpQuestion[] = [
  { key: 'paid', topic: 'Getting paid', ask: 'When will I get paid?', words: 'payment money advance balance how receive', steps: ['The brand pays an advance, then the rest at the end. A small job is paid in one go.', 'Every payment shows inside your project.', 'Paid you directly? Open the project and confirm the money came.'], to: 'projects' },
  { key: 'earned', topic: 'Getting paid', ask: 'Where can I see what I earned?', words: 'earning income total money month', steps: ['Tap the earnings card on Home.', 'You see each month, and what is still to come.'], to: 'earned' },
  { key: 'price', topic: 'Getting paid', ask: 'How do I change my price?', words: 'price negotiable fixed', steps: ['Slide to your new price, or tap it to type.', 'Pick fixed or open to offers, and save.'], to: 'price' },
  { key: 'gst', topic: 'Getting paid', ask: 'How do I add my GST number?', words: 'gst tax invoice bill', steps: ['Open Edit profile.', 'Type it in GST number, and save.'], to: 'edit' },
  { key: 'request', topic: 'Brands', ask: 'How do I answer a request?', words: 'reply accept decline hold respond brand', steps: ['Open Requests and tap the brand.', 'Check the brief and the budget.', 'Accept, put it on hold or decline.'], to: 'requests' },
  { key: 'found', topic: 'Brands', ask: 'Why can’t brands find me?', words: 'search visible hidden locked see', steps: ['Brands find you once your Instagram is verified.', 'It takes a few minutes.'], to: 'instagram' },
  { key: 'work', topic: 'Brands', ask: 'How do I get projects?', words: 'need give want project campaign apply brand find work collab promotion deal', steps: ['Influnet manages the brand deals you get. It does not hand out projects.', 'When a brand messages you, send your Influnet link. Their request comes to you here.', 'Some brands also post campaigns, and you can apply to those.'], to: 'how' },
  { key: 'block', topic: 'Brands', ask: 'How do I block or report someone?', words: 'spam abuse fake stop', steps: ['Open their profile and tap the menu.', 'Tap Block to stop all contact, or Report to tell us.', 'People you blocked are listed in Settings.'], to: 'blocked' },
  { key: 'share', topic: 'My page', ask: 'How do I share my page?', words: 'link copy bio send', steps: ['Tap Share on the Your page card on Home.', 'Send it to a brand, or paste it in your bio.'], to: 'page' },
  { key: 'links', topic: 'My page', ask: 'How do I add my shop or blog link?', words: 'link links linktree website podcast course url', steps: ['Tap Add a link.', 'Type its name and web address.', 'It shows on your public page.'], to: 'links' },
  { key: 'bio-line', topic: 'My page', ask: 'What do I write in my Instagram bio?', words: 'no dm dms line text collab', steps: ['Pick a line, or write your own.', 'Copy it and paste it in your Instagram bio.'], to: 'bioLine' },
  { key: 'photo', topic: 'My page', ask: 'How do I change my photo or bio?', words: 'name image headline', steps: ['Open Edit profile.', 'Change your photo, name or bio, and save.'], to: 'edit' },
  { key: 'city', topic: 'My page', ask: 'How do I change my city?', words: 'state moved', steps: ['Type your new city, or swipe to your state.', 'Save it.'], to: 'place' },
  { key: 'niche', topic: 'My page', ask: 'How do I change what I create?', words: 'niche topic category format', steps: ['Tap the topics you make, or add your own.', 'Pick your formats, and save.'], to: 'work' },
  { key: 'design', topic: 'My page', ask: 'How do I change how my page looks?', words: 'design style template colour color', steps: ['Open Page designs.', 'Tap a design to see it full screen.', 'Use the one you like.'], to: 'design' },
  { key: 'portfolio', topic: 'My page', ask: 'How do I add my past work?', words: 'portfolio reel video sample', steps: ['Open Portfolio.', 'Tap Add past work and paste the link.'], to: 'portfolio' },
  { key: 'visitors', topic: 'My page', ask: 'Who looked at my page?', words: 'views visitor viewed seen', steps: ['Tap Link views on Home.', 'You see how many people came, and where from.'], to: 'views' },
  { key: 'verify', topic: 'Verifying', ask: 'How do I verify my Instagram?', words: 'badge blue not pending still', steps: ['Copy your Influnet link.', 'Add it to your Instagram profile.', 'Come back and tap verify.'], to: 'instagram' },
  { key: 'change-instagram', topic: 'Verifying', ask: 'How do I change my Instagram?', words: 'handle wrong username', steps: ['Tap Change and type the right one.', 'Verify it, and your badge comes back.'], to: 'instagram' },
  { key: 'youtube', topic: 'Verifying', ask: 'How do I add YouTube?', words: 'facebook threads twitter channel connect platform social', steps: ['Open Social accounts.', 'Pick YouTube and type your channel.', 'Add your Influnet link there and tap Verify.'], to: 'socials' },
  { key: 'draft', topic: 'Projects', ask: 'How do I send my draft?', words: 'upload video file submit share', steps: ['Open the project.', 'The card at the top is your next step.', 'Add your video or link and send it.'], to: 'projects' },
  { key: 'turn', topic: 'Projects', ask: 'Whose move is it now?', words: 'turn waiting stuck next step stage', steps: ['Open Projects.', 'Each one says if it is waiting for you.'], to: 'projects' },
  { key: 'reminder', topic: 'Projects', ask: 'How do I set a shoot reminder?', words: 'date alarm calendar schedule', steps: ['Open Reminders.', 'Tap New shooting reminder and pick the day.'], to: 'reminders' },
  { key: 'old', topic: 'Projects', ask: 'Where are my old projects?', words: 'finished past deleted restore completed', steps: ['Open Projects, then Finished.', 'Deleted ones are there too, and you can bring them back.'], to: 'done' },
  { key: 'quiet', topic: 'My account', ask: 'How do I stop notifications?', words: 'sound silent reminder', steps: ['Open Settings, then Notifications.', 'Switch off what you don’t want.', 'Messages and payment alerts always come.'], to: 'notify' },
  { key: 'missing', topic: 'My account', ask: 'Why am I not getting notifications?', words: 'missing push alert receive arrive', steps: ['Open Settings, then Notifications.', 'Turn on Push notifications.', 'If your phone asks, tap Allow.'], to: 'notify' },
  { key: 'switch', topic: 'My account', ask: 'How do I use two accounts?', words: 'switch second another add', steps: ['Open Settings and tap Switch account.', 'Add the other one. You stay signed in to both.'], to: 'settings' },
  { key: 'signout', topic: 'My account', ask: 'How do I sign out?', words: 'leave exit', steps: ['Open Settings.', 'Sign out is near the bottom.'], to: 'settings' },
  { key: 'devices', topic: 'My account', ask: 'How do I sign out another phone?', words: 'lost device stolen', steps: ['Open Devices.', 'Tap the phone you don’t use, then sign it out.'], to: 'devices' },
  { key: 'stars', topic: 'My account', ask: 'How do I get more stars?', words: 'level points earn reward', steps: ['Open the app every day.', 'Reply to brands quickly.', 'Verify your accounts.'], to: 'level' },
  { key: 'pro', topic: 'My account', ask: 'What does Pro give me?', words: 'plan price benefit', steps: ['Open Influnet Pro.', 'Compare Free and Pro side by side.'], to: 'pro' },
  { key: 'human', topic: 'My account', ask: 'How do I talk to someone?', words: 'speak human person support team help contact call problem issue broken bug', steps: ['Open Influnet Support.', 'Write to us. A real person answers in that chat.'], to: 'support' },
  { key: 'delete', topic: 'My account', ask: 'How do I delete my account?', words: 'leave', steps: ['Finish or cancel your active projects first.', 'Open Settings, then Delete account at the bottom.', 'This can’t be undone.'], to: 'settings' },
];

/** Shown when nothing matched. */
export const HELP_POPULAR = ['paid', 'verify', 'request', 'share'];

/** Typed out in Home's search bar, one after another. Short enough for the smallest phone. */
export const HELP_TYPED = ['paid', 'visitors', 'price', 'work', 'share', 'stars'];

// ── Matching ──────────────────────────────────────────────────────

/** Words that say nothing about what someone wants. */
const STOP = new Set('a an the i im me my mine is are am do does did can cant could to for of in on at how what when where why who whose will want need with and or it this that be get please show see go open way someone influnet app'.split(' '));

/** Different words for one thing. */
const SAME = new Map(Object.entries({
  paisa: 'money', cash: 'money', salary: 'money', amount: 'money',
  payment: 'pay', payout: 'pay', paid: 'pay', withdraw: 'pay',
  insta: 'instagram', ig: 'instagram', yt: 'youtube', fb: 'facebook',
  modify: 'change', update: 'change', edit: 'change', edited: 'change',
  remove: 'delete', close: 'delete',
  pic: 'photo', picture: 'photo', dp: 'photo', image: 'photo',
  rate: 'price', charge: 'price', cost: 'price', fee: 'price',
  logout: 'signout', mute: 'stop', disable: 'stop', off: 'stop',
  mobile: 'phone', company: 'brand', companies: 'brand', job: 'work',
  tick: 'badge', location: 'city', place: 'city', theme: 'design', look: 'design',
  subscription: 'pro', premium: 'pro', upgrade: 'pro',
  verified: 'verify', verification: 'verify', verifying: 'verify',
  harass: 'report', harassment: 'report', scam: 'report', fraud: 'report', cheat: 'report',
}));

/** "projects" and "uploading" as "project" and "upload". */
function stem(word: string): string {
  let w = word;
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing') && w !== 'earning') w = w.slice(0, -3);
  return w;
}

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\b(sign|log)(ing)? ?out\b/g, 'signout')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w))
    .map((w) => SAME.get(w) ?? SAME.get(stem(w)) ?? stem(w))
    .filter((w) => !STOP.has(w));
}

/** One letter added, missing, wrong, or two swapped. Short words must be exact. */
function oneLetterOff(a: string, b: string): boolean {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

interface Entry {
  question?: HelpQuestion;
  place?: HelpPlaceKey;
  title: Set<string>;
  all: Set<string>;
}

const ENTRIES: Entry[] = [
  ...HELP_QUESTIONS.map((q) => ({ question: q, title: new Set(wordsOf(q.ask)), all: new Set(wordsOf(`${q.ask} ${q.words}`)) })),
  ...(Object.keys(HELP_PLACES) as HelpPlaceKey[]).map((k) => ({ place: k, title: new Set(wordsOf(HELP_PLACES[k].title)), all: new Set(wordsOf(`${HELP_PLACES[k].title} ${HELP_PLACES[k].words}`)) })),
];

/** How many entries use a word: the rarer it is, the more it says. */
const USES = new Map<string, number>();
for (const e of ENTRIES) for (const w of e.all) USES.set(w, (USES.get(w) ?? 0) + 1);

export interface HelpResult {
  /** The one question this clearly is. Null when several fit about as well. */
  answer: HelpQuestion | null;
  questions: HelpQuestion[];
  places: HelpPlaceKey[];
}

/**
 * How much of what they wrote this question is really about, 0 to 1. Whole words only:
 * while typing, "hi" may become "hidden", but a sent "hi" is a hello.
 */
export function helpFit(text: string, question: HelpQuestion): number {
  const asked = [...new Set(wordsOf(text))];
  const words = [...(ENTRIES.find((e) => e.question === question)?.all ?? [])];
  return asked.length ? asked.filter((a) => words.some((w) => w === a || oneLetterOff(a, w))).length / asked.length : 0;
}

/** Null when they have not said anything yet: an empty box, or only "how do I". */
export function findHelp(text: string): HelpResult | null {
  const asked = [...new Set(wordsOf(text))];
  if (!asked.length) return null;
  const found = ENTRIES.map((entry) => {
    let sum = 0;
    let hits = 0;
    for (const a of asked) {
      let best = 0;
      for (const w of entry.all) {
        const match = w === a ? 1 : a.length > 1 && w.startsWith(a) ? 0.75 : oneLetterOff(a, w) ? 0.6 : 0;
        if (match) best = Math.max(best, (match * (entry.title.has(w) ? 1.5 : 1)) / Math.sqrt(USES.get(w) ?? 1));
      }
      if (best) {
        hits++;
        sum += best;
      }
    }
    return { entry, score: (sum * hits) / asked.length, fits: hits / asked.length > 0.5 };
  })
    .filter((f) => f.fits)
    .sort((a, b) => b.score - a.score);

  const good = found.filter((f) => f.score >= (found[0]?.score ?? 0) * 0.4);
  const questions = good.filter((f) => f.entry.question);
  const clear = questions.length > 0 && (questions.length === 1 || questions[0].score >= questions[1].score * 1.12);
  const list = questions.slice(0, 4).map((f) => f.entry.question!);
  return {
    answer: clear ? list[0] : null,
    questions: clear ? list.slice(1) : list,
    places: good.filter((f) => f.entry.place).slice(0, 4).map((f) => f.entry.place!),
  };
}
