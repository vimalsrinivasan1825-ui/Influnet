/**
 * What the v3 prototype shows: every flow, every screen in it, and how
 * scripts/capture-prototype.mjs gets there in the real app.
 *
 * A screen is [id, title, account, path, steps, links].
 *   path   an app path. {chat} {request} {campaign} are the account's own first ones.
 *   steps  'tap:Label' 'fill:Placeholder=text' 'code' (the first code box) 'keys:123456' 'wait:ms' 'top' (close what is over Home)
 *   links  { 'Label': 'screen id' } for buttons that differ from LINKS below.
 * Nothing is sent: the capture answers every write itself.
 */
const C = 'creator.sourav';
const B = 'biz.plum';

/** Sign-up, one step after another; each screen starts from the first. */
const su = [
  ['fill:Your name=Arjun Nair'],
  ['fill:yourname=arjunnair', 'wait:1200'],
  ['fill:you@example.com=hello@example.com', 'fill:Create a password=demo-pass-1', 'fill:Repeat your password=demo-pass-1', 'wait:1200'],
  ['fill:+91 98765 43210=9876543210', 'wait:900', 'tap:Send OTP', 'code', 'keys:123456'],
  ['fill:@yourhandle=arjunnair', 'wait:1200', 'tap:Connect', 'wait:1200'],
  ["tap:^I've added it", 'wait:3000'],
  ['fill:Food and travel creator from Chennai. I make recipe reels and honest restaurant reviews.=Food and travel from Kochi. Honest reviews and slow mornings.', 'tap:Travel', 'tap:Food & Cooking', 'tap:Reel'],
  ['tap:Male', 'fill:5000=8000', 'tap:Yes', 'fill:Bengaluru=Kochi', 'tap:Kerala'],
];
const upTo = (steps, n) => steps.slice(0, n).flatMap((s) => [...s, 'tap:Continue']);
const bsu = [
  ['fill:Arjun Mehta=Sneha Kulkarni', 'fill:Kadai Foods=Poppy & Fig', 'fill:kadaifoods=poppyandfig', 'wait:1200'],
  ['fill:you@company.com=hello@example.com', 'fill:Create a password=demo-pass-1', 'wait:1200'],
  ['fill:+91 98765 43210=9876543210', 'wait:900', 'tap:Send OTP', 'code', 'keys:123456'],
  ['tap:Beauty & Personal Care'],
  ['tap:₹25K – ₹50K', 'tap:Reel'],
  ['fill:kadaifoods.com=poppyandfig.example', 'fill:Chennai=Mumbai', 'fill:12, Anna Salai, Chennai 600002=4, Hill Road, Mumbai 400050', 'tap:Maharashtra'],
];

/** One project, step by step, from each side. Each step is a different demo project. */
const STEPS = [
  ['agree', 'Agree on the deal', 632, 'creator.arjun'],
  ['advance', 'Advance to pay', 634, 'creator.kiran'],
  ['claim', 'Paid another way, waiting for a yes', 636, 'creator.masoom'],
  ['advance-in', 'The advance is in', 567, 'creator.sourav'],
  ['plan', 'Plan the content', 638, 'creator.nagma'],
  ['confirm', 'Confirm the plan', 640, 'creator.nisha'],
  ['shoot', 'Shoot', 642, 'creator.sourav'],
  ['edit', 'Edit', 644, 'creator.arjun'],
  ['review', 'Review the draft', 646, 'creator.kiran'],
  ['changes', 'Changes asked for', 648, 'creator.masoom'],
  ['final', 'Final payment', 650, 'creator.nagma'],
  ['done', 'Finished', 652, 'creator.nisha'],
];
const project = (prefix, who) => STEPS.map(([id, title, n, creator], i, all) => [
  // A creator is offered a place in the portfolio first; that card is a screen of its own.
  `${prefix}p-${id}`, `${i + 1} · ${title}`, who ?? creator, `projects/${n}`, id === 'done' && !who ? ['tap:Not now'] : [],
  { '*slide': all[i + 1] && `${prefix}p-${all[i + 1][0]}` },
]);

/** Every look a public page can have, tried in the app. `creator.sourav#90a` is that account with 90 stars, on a phone of its own. */
const LOOKS = [['studio', 'Studio, free'], ['cover', 'Cover, free'], ['bento', 'Bento, 40 stars'], ['night', 'Night, 80 stars'], ['story', 'Story, 100 stars'], ['post', 'Postcard, 120 stars'], ['gallery', 'Gallery, 150 stars'], ['spotlight', 'Spotlight, 200 stars']];

export const FLOWS = [
  {
    id: 'page-designs', name: 'How it works in the app', role: 'creator', section: 'page', screens: [
      ['page-settings', 'Where it is: Settings', `${C}#260a`, 'settings', ['wait:300'], { 'Page designs': 'page-designs' }],
      ['page-designs', 'Your public page', `${C}#260a`, 'page-designs', [], Object.fromEntries(LOOKS.map(([k, n]) => [`${n.split(',')[0]}. `, `look-${k}`]))],
      ['look-try', 'Try one with your own work', `${C}#260a`, 'page-designs/spotlight', ['wait:600'], { 'Get it': 'look-get', Close: 'page-designs' }],
      ['look-get', 'Get it with stars', `${C}#260b`, 'page-designs/spotlight', ['wait:600', 'tap:^Get it, '], { 'Get it for': 'look-yours', '*sheet': 'look-try' }],
      ['look-yours', 'It is yours', `${C}#260c`, 'page-designs/spotlight', ['wait:600', 'tap:^Get it, ', 'tap:^Get it for'], { 'Put it on my page': 'page-designs-done' }],
      ['page-designs-done', 'On your page', `${C}#260d`, 'page-designs/spotlight', ['wait:600', 'tap:^Get it, ', 'tap:^Get it for', 'tap:^Put it on my page', 'wait:900'], { 'See it': 'look-mine', ...Object.fromEntries(LOOKS.map(([k, n]) => [`${n.split(',')[0]}. `, k === 'spotlight' ? 'look-mine' : `look-${k}`])) }],
      ['look-mine', 'Your page, no name across it', `${C}#260e`, 'page-designs/spotlight', ['wait:600', 'tap:^Get it, ', 'tap:^Get it for', 'tap:^Put it on my page', 'wait:900', 'tap:^See it'], { Close: 'page-designs-done' }],
      ['look-short', 'Not enough stars yet', `${C}#90a`, 'page-designs/gallery', ['wait:600', 'tap:^Get it, '], { 'See all the ways': 'level', '*sheet': 'look-gallery' }],
    ],
  },
  {
    id: 'page-looks', name: 'Try every look in the app', role: 'creator', section: 'page', screens: LOOKS.map(([k, n]) => [`look-${k}`, n, `${C}#90a`, `page-designs/${k}`, ['wait:600'], { 'Get it': k === 'gallery' ? 'look-short' : k === 'spotlight' ? 'look-get' : `look-${k}`, 'Use this look': 'page-designs', Close: 'page-designs' }]),
  },
  {
    id: 'start', name: 'Open the app', role: 'both', screens: [
      ['splash', 'Opening', null, 'welcome', ['intro']],
      ['welcome', 'Welcome', null, 'welcome', [], { Next: 'welcome-2' }],
      ['welcome-2', 'Welcome, second card', null, 'welcome', ['tap:Next'], { Next: 'welcome-3' }],
      ['welcome-3', 'Welcome, last card', null, 'welcome', ['tap:Next', 'tap:Next'], { 'Get started': 'role' }],
      ['role', 'Creator or business', null, 'signup'],
      ['login', 'Log in', null, 'login', [], { 'Sign in': 'home', 'Create account': 'role' }],
      ['forgot', 'Forgot password', null, 'forgot-password'],
    ],
  },
  {
    id: 'signup-creator', name: 'Creator sign-up', role: 'creator', screens: [
      ['su-start', 'Before you start', null, 'signup/start?role=creator', [], { 'Create account': 'su-1' }],
      ['su-1', '1 · Your name', null, 'signup/creator', su[0], { Continue: 'su-2' }],
      ['su-2', '2 · Your link', null, 'signup/creator', [...upTo(su, 1), ...su[1]], { Continue: 'su-3' }],
      ['su-3', '3 · Your account', null, 'signup/creator', [...upTo(su, 2), ...su[2]], { Continue: 'su-4' }],
      ['su-4', '4 · Your phone', null, 'signup/creator', [...upTo(su, 3), ...su[3].slice(0, 2)], { 'Send OTP': 'su-4b' }],
      ['su-4b', '4 · The code', null, 'signup/creator', [...upTo(su, 3), ...su[3].slice(0, 3)], { Continue: 'su-5' }],
      ['su-4c', '4 · Phone verified', null, 'signup/creator', [...upTo(su, 3), ...su[3]], { Continue: 'su-5' }],
      ['su-5', '5 · Connect socials', null, 'signup/creator', [...upTo(su, 4), ...su[4].slice(0, 1)], { Connect: 'su-5b' }],
      ['su-5b', '5 · Connected', null, 'signup/creator', [...upTo(su, 4), ...su[4]], { Continue: 'su-6' }],
      ['su-6', '6 · Confirm your Instagram', null, 'signup/creator', upTo(su, 5), { "I've added it": 'su-7' }],
      ['su-7', '7 · What you make', null, 'signup/creator', [...upTo(su, 6), ...su[6]], { Continue: 'su-8' }],
      ['su-8', '8 · Your rate and city', null, 'signup/creator', [...upTo(su, 7), ...su[7]], { 'Create account': 'home' }],
    ],
  },
  {
    id: 'signup-brand', name: 'Business sign-up', role: 'brand', screens: [
      ['bsu-start', 'Before you start', null, 'signup/start?role=business', [], { 'Create account': 'bsu-1' }],
      ['bsu-1', '1 · Your brand', null, 'signup/business', bsu[0], { Continue: 'bsu-2' }],
      ['bsu-2', '2 · Your account', null, 'signup/business', [...upTo(bsu, 1), ...bsu[1]], { Continue: 'bsu-3' }],
      ['bsu-3', '3 · Your phone', null, 'signup/business', [...upTo(bsu, 2), ...bsu[2]], { Continue: 'bsu-4' }],
      ['bsu-4', '4 · What you do', null, 'signup/business', [...upTo(bsu, 3), ...bsu[3]], { Continue: 'bsu-5' }],
      ['bsu-5', '5 · How you work', null, 'signup/business', [...upTo(bsu, 4), ...bsu[4]], { Continue: 'bsu-6' }],
      ['bsu-6', '6 · Where you are', null, 'signup/business', [...upTo(bsu, 5), ...bsu[5]], { 'Create account': 'b-home' }],
    ],
  },
  {
    id: 'tabs', name: 'The five tabs', role: 'creator', screens: [
      ['star', 'Home, the day’s star', C, 'home', ['wait:2500'], { Close: 'home', 'How to get more stars': 'stars' }],
      ['home', 'Home', C, 'home', ['top']],
      ['requests', 'Requests', C, 'requests'],
      ['messages', 'Messages', C, 'messages'],
      ['projects', 'Projects', C, 'projects'],
      ['projects-external', 'Projects, your own', C, 'projects', ['tap:External']],
      ['campaigns', 'Campaigns', C, 'campaigns'],
      ['campaigns-applied', 'Campaigns, applied', C, 'campaigns', ['tap:Applied']],
      ['campaigns-saved', 'Campaigns, saved', C, 'campaigns', ['tap:Saved']],
    ],
  },
  {
    id: 'b-tabs', name: 'The five tabs', role: 'brand', screens: [
      ['b-today', 'Home, what needs you', B, 'home', ['wait:2500'], { Close: 'b-home' }],
      ['b-home', 'Home', B, 'home', ['top']],
      ['b-requests', 'Requests', B, 'requests'],
      ['b-messages', 'Messages', B, 'messages'],
      ['b-projects', 'Projects', B, 'projects'],
      ['b-campaigns', 'My campaigns', B, 'campaigns'],
      ['b-campaigns-all', 'Everyone’s campaigns', B, 'campaigns', ['tap:Everyone']],
    ],
  },
  {
    id: 'menu', name: 'Side menu and accounts', role: 'creator', screens: [
      ['menu', 'Side menu', C, 'home', ['top', 'tap:^Your menu'], { 'Close menu': 'home', Close: 'home' }],
      ['accounts', 'Switch account', C, 'home', ['top', 'tap:^Your menu', 'wait:500', 'tap:Switch account']],
      ['profile', 'My profile', C, 'profile'],
      ['edit-profile', 'Edit profile', C, 'edit-profile'],
      ['profile-design', 'Profile design', C, 'profile-design'],
      ['profile-viewers', 'Who looked at you', C, 'profile-viewers'],
      ['portfolio', 'Portfolio', C, 'portfolio'],
      ['portfolio-add', 'Add to portfolio', C, 'portfolio/add'],
      ['contacts', 'Contacts', C, 'contacts'],
      ['contact', 'New contact', C, 'contact'],
      ['reminders', 'Reminders', C, 'reminders'],
      ['reminder', 'New reminder', C, 'reminder'],
      ['personal-project', 'Add your own project', C, 'personal-project'],
      ['reviews', 'Reviews', C, 'reviews'],
      ['connections', 'Connections', C, 'connections'],
    ],
  },
  {
    id: 'b-menu', name: 'Side menu and accounts', role: 'brand', screens: [
      ['b-menu', 'Side menu', B, 'home', ['top', 'tap:^Your menu'], { 'Close menu': 'b-home', Close: 'b-home' }],
      ['b-accounts', 'Switch account', B, 'home', ['top', 'tap:^Your menu', 'wait:500', 'tap:Switch account']],
      ['b-profile', 'My profile', B, 'profile'],
      ['b-edit-profile', 'Edit profile', B, 'edit-profile'],
      ['b-spend', 'Paid to creators', B, 'insights?show=money'],
      ['b-verify', 'Verify business email', B, 'verify-business-email'],
      ['b-connections', 'Connections', B, 'connections'],
    ],
  },
  {
    id: 'deal', name: 'A request becomes a project', role: 'creator', screens: [
      ['request', 'A request', C, 'requests/{request}', [], { Accept: 'request-accept', Decline: 'request-decline' }],
      ['request-accept', 'Accept it?', C, 'requests/{request}', ['tap:Accept'], { Accept: 'chat', '*sheet': 'chat' }],
      ['request-decline', 'Decline it?', C, 'requests/{request}', ['tap:Decline'], { '*sheet': 'requests' }],
      ['chat', 'Chat', C, 'conversations/{chat}', ['wait:2500']],
      ['chat-options', 'Chat options', C, 'conversations/{chat}', ['wait:2500', 'tap:Chat options'], { '*sheet': 'chat' }],
      ['chat-send', 'Send a photo or file', C, 'conversations/{chat}', ['wait:2500', 'tap:Attach'], { '*sheet': 'chat' }],
    ],
  },
  { id: 'project', name: 'A project, start to finish', role: 'creator', screens: project('') },
  {
    id: 'project-more', name: 'Inside a project', role: 'creator', screens: [
      ['project-menu', 'More options', C, 'projects/642', ['tap:More options'], { '*sheet': 'p-shoot' }],
      ['project-road', 'From start to finish', C, 'projects/642', ['tap:From start to finish']],
      ['project-files', 'Files and receipts', C, 'projects/642/files'],
      ['project-agreement', 'Agreement', C, 'projects/642/agreement'],
      ['project-changes', 'Change the deal', C, 'projects/642/change-requests'],
      ['project-ask', 'Ask for a change', C, 'projects/642/change-requests', ['tap:Ask for a change'], { '*sheet': 'project-changes' }],
      ['project-activity', 'Everything that happened', C, 'projects/642/activity'],
      ['project-portfolio', 'Add it to your portfolio', 'creator.nisha', 'projects/652', [], { 'Not now': 'p-done', 'Add it': 'portfolio' }],
      ['projects-finished', 'Finished projects', C, 'projects/finished'],
      ['projects-deleted', 'Deleted projects', C, 'projects/deleted'],
    ],
  },
  {
    id: 'b-hire', name: 'Find and hire a creator', role: 'brand', screens: [
      ['b-search', 'Find a creator', B, 'search', [], { Search: 'b-search-found' }],
      ['b-search-found', 'Found them', B, 'search', ['fill:Username, Instagram or link=souravjoshi', 'wait:400', 'enter', 'wait:2500'], { 'View profile': 'b-creator', 'Send a request': 'b-request-new' }],
      ['b-creator', 'A creator', B, 'creator/arjunnair', [], { 'Work with me': 'b-request-new' }],
      ['b-request-new', 'New request', B, 'requests/new?to=x&name=Arjun%20Nair', [], { '*submit': 'b-requests' }],
      ['b-request', 'A request you sent', B, 'requests/{request}'],
      ['b-chat', 'Chat', B, 'conversations/{chat2}', ['wait:2500']],
    ],
  },
  {
    id: 'b-campaign', name: 'Post a campaign', role: 'brand', screens: [
      ['b-campaign-new', 'New campaign', B, 'campaigns/new'],
      ['b-campaign', 'A campaign', B, 'campaigns/{campaign}'],
    ],
  },
  { id: 'b-project', name: 'A project, start to finish', role: 'brand', screens: project('b', B) },
  {
    id: 'b-project-more', name: 'Inside a project', role: 'brand', screens: [
      ['b-paid-other', 'I paid another way', B, 'projects/634', ['tap:I paid another way'], { '*sheet': 'bp-advance' }],
      ['b-project-menu', 'More options', B, 'projects/642', ['tap:More options'], { '*sheet': 'bp-shoot' }],
      ['b-project-road', 'From start to finish', B, 'projects/642', ['tap:From start to finish']],
      ['b-project-files', 'Files and receipts', B, 'projects/642/files'],
      ['b-project-agreement', 'Agreement', B, 'projects/642/agreement'],
      ['b-project-changes', 'Change the deal', B, 'projects/642/change-requests'],
      ['b-project-activity', 'Everything that happened', B, 'projects/642/activity'],
      ['b-projects-finished', 'Finished projects', B, 'projects/finished'],
      ['b-projects-deleted', 'Deleted projects', B, 'projects/deleted'],
    ],
  },
  {
    id: 'campaign', name: 'Apply to a campaign', role: 'creator', screens: [
      ['campaign', 'A campaign', C, 'campaigns/{campaign}', [], { Apply: 'campaign-apply' }],
      ['campaign-apply', 'Apply', C, 'campaigns/{campaign}', ['tap:Apply'], { '*sheet': 'campaigns-applied' }],
      ['campaign-brand', 'The brand', C, 'business/{brand}'],
    ],
  },
  {
    id: 'verify', name: 'Get verified', role: 'creator', screens: [
      ['socials', 'Social accounts', C, 'social-accounts'],
      ['social-numbers', 'Your numbers', C, 'social-analytics'],
      ['verification', 'Verification', C, 'verification'],
      ['verification-guide', 'How it works', C, 'verification-guide'],
      ['insights', 'Money earned', C, 'insights?show=money'],
      ['insights-visitors', 'Visitors', C, 'insights?show=visitors'],
    ],
  },
  {
    id: 'level', name: 'Level up', role: 'creator', screens: [
      ['level', 'Your level', C, 'level'],
      ['stars', 'Your stars', C, 'level/stars'],
    ],
  },
  {
    id: 'first', name: 'First collab, with Influnet', role: 'creator', screens: [
      ['first-locked', 'Not open yet', C, 'first-collab', [], { 'Verify Instagram': 'verification' }],
      ['first', 'The offer', C, 'first-collab', [], { "Yes, let's do it": 'first-idea', 'Ask first': 'first-chat', 'Not now': 'first-later', '*collab': { status: 'offered' } }],
      ['first-chat', 'Ask anything', C, 'first-collab/chat', [], { "Yes, let's do it": 'first-idea', 'Talk to a person': 'first-help', '*collab': { status: 'offered', trail: [{ kind: 'question', detail: 'ad' }] } }],
      ['first-later', 'Not now', C, 'first-collab', ['tap:Not now'], { '*sheet': 'first', '*collab': { status: 'offered' } }],
      ['first-idea', 'Pick an idea', C, 'first-collab', [], { '*submit': 'first-plan', '*collab': { status: 'accepted', post_by: '2027-01-11' } }],
      ['first-plan', 'Your plan', C, 'first-collab', [], { '*submit': 'first-count', '*collab': { status: 'planned', idea: 'day', post_on: '2027-01-02', post_by: '2027-01-11' } }],
      ['first-count', 'Counting views', C, 'first-collab', [], { '*submit': 'first-won', '*collab': { status: 'counting', idea: 'day', posted_at: '2026-12-27T09:00:00Z', count_until: '2027-01-10', views: 12400, reel_url: 'https://www.instagram.com/reel/demo/' } }],
      ['first-won', 'You did it', C, 'first-collab', [], { 'See my plan': 'plan', 'Find a paid campaign': 'campaigns', '*collab': { status: 'won', idea: 'day', views: 23800, reward_until: '2027-03-28' } }],
      ['first-missed', 'One more try', C, 'first-collab', [], { 'Try again': 'first-idea', '*collab': { status: 'missed', views: 9100 } }],
      ['first-help', 'Get a call', C, 'first-collab/help'],
    ],
  },
  {
    id: 'pro', name: 'Influnet Pro', role: 'creator', screens: [
      ['plan', 'Plan and billing', C, 'billing', [], { 'Pay now': 'plan-pay', 'Pay our team directly': 'plan-team', 'Compare Free and Pro': 'plan-compare' }],
      ['plan-pay', 'Pay now', C, 'billing', ['tap:^Pay now'], { '*sheet': 'plan' }],
      ['plan-team', 'Pay our team', C, 'billing', ['tap:^Pay our team directly'], { '*sheet': 'support' }],
      ['plan-compare', 'Free and Pro', C, 'billing', ['tap:^Compare Free and Pro'], { '*sheet': 'plan' }],
    ],
  },
  {
    id: 'settings', name: 'Settings and help', role: 'creator', screens: [
      ['notifications', 'Notifications', C, 'notifications'],
      ['settings', 'Settings', C, 'settings'],
      ['settings-push', 'Notification settings', C, 'notification-settings'],
      ['settings-email', 'Emails', C, 'email-preferences'],
      ['devices', 'Devices', C, 'devices'],
      ['blocked', 'Blocked accounts', C, 'blocked-accounts'],
      ['activity', 'My activity', C, 'activity'],
      ['guides', 'How things work', C, 'guides'],
      ['support', 'Influnet Support', C, 'support'],
      ['feedback', 'Send feedback', C, 'feedback'],
      ['legal', 'Legal', C, 'legal'],
      ['delete-account', 'Delete account', C, 'settings', ['tap:^Delete account'], { '*sheet': 'settings' }],
    ],
  },
  {
    id: 'b-settings', name: 'Settings and help', role: 'brand', screens: [
      ['b-notifications', 'Notifications', B, 'notifications'],
      ['b-settings', 'Settings', B, 'settings'],
      ['b-settings-push', 'Notification settings', B, 'notification-settings'],
      ['b-devices', 'Devices', B, 'devices'],
      ['b-support', 'Influnet Support', B, 'support'],
      ['b-guides', 'How things work', B, 'guides'],
    ],
  },
];

/**
 * Where a button goes, by its label. Tried in order, after a screen's own links.
 * A brand screen takes the brand's version of the same screen where there is one.
 */
export const LINKS = [
  // The person or brand on the other side.
  [/See .* profile$|^View .* profile$|^Rohan. View profile|^See who |^Show contact details/, 'campaign-brand', 'b-creator'],
  [/^Kavin\. View profile$/, 'b-creator'],
  // One project, by its name, at the step it stands at.
  [/^Start a chat about /, 'chat'],
  ...[['Pongal saree reel', 'agree'], ['Rose serum launch reel', 'advance'], ['Filter coffee stories', 'claim'], ['Weekend brunch reel', 'advance-in'], ['Hampi travel vlog', 'plan'],
    ['Silver jewellery lookbook', 'confirm'], ['Running shoes morning reel', 'shoot'], ['Millet snacks taste test', 'edit'], ['Night cream routine', 'review'],
    ['Kitchen makeover video', 'changes'], ['Wedding guest makeup reel', 'final'], ['Handloom day carousel', 'done']].map(([n, step]) => [new RegExp(`^${n}`), `p-${step}`]),
  [/\. In progress\. |\. Awaiting reply\. /, 'request'],
  // The bar at the bottom, and Home.
  [/^Home(,|$)/, 'home'], [/^Requests(,|:|\.|$)|^Proposals|^Awaiting reply|^See your requests|^Sent requests/, 'requests'], [/^Messages(,|$)/, 'messages'],
  [/^Projects(,|:|$)|^All projects|^See your projects|^To do|^\d+ (active|finished) projects|^\d+ projects need/, 'projects'],
  [/^Campaigns(,|$)|^See all, |^Find work|^Want more requests|^Reach more creators|^Live campaigns/, 'campaigns'],
  [/^Your menu/, 'menu'], [/^Notifications/, 'notifications'], [/^See \d+ things|^Open project$/, 'projects'],
  [/^Find out your level|^Debut|^See every star|^See how/, 'level'], [/stars?[.,]/, 'stars'],
  [/^Link views|^Link taps|^Profile views|^\d+ profile views|^Page views|^Your page/, 'profile-viewers'], [/^Socials/, 'social-numbers'],
  [/^Earned in/, 'insights'], [/^Spent in|^Paid to creators/, 'insights', 'b-spend'], [/^View details|^See the details/, 'p-final'],
  [/^Your first collab|^First collab/, 'first'], [/^Verify (your|now|an account)|^Verify (YouTube|Instagram)|^Verification|^Start verification/, 'verification'],
  [/^Post a campaign|^New campaign/, 'campaign', 'b-campaign-new'], [/^Vitamin C serum/, 'campaign'],
  [/^(Candle-lit|Fitness band|Smart desk|Pongal at home|Commute test|Small-room|One lipstick|Gym playlist|Open (Fitness|Smart|Pongal))/, 'campaign'],
  [/^(Find a creator|Search for a creator)/, 'b-search'], [/^Publish/, 'b-campaign'],
  // Side menu, profile, settings.
  [/Open your profile$|^(Arjun Nair|Poppy & Fig)\. View profile|^See your profile/, 'profile'],
  [/^Portfolio$/, 'portfolio'], [/^Add past work|^Add portfolio/, 'portfolio-add'], [/^Contacts$/, 'contacts'], [/^Add client contact/, 'contact'],
  [/^Reminders$/, 'reminders'], [/^New shooting reminder|^Set a reminder/, 'reminder'], [/^Social accounts|^Add or change accounts|^Add more socials|^Link Facebook/, 'socials'],
  [/^Influnet Pro|^See my plan/, 'plan'], [/^Verify business email/, 'b-verify'], [/^\S+ Connections|^Unknown connections/, 'connections'],
  [/^Settings/, 'settings'], [/^Switch account/, 'accounts'], [/^Edit profile/, 'edit-profile'], [/^Profile design/, 'profile-design'], [/^Page designs/, 'page-designs'],
  [/^Email\. /, 'settings-email'], [/^Devices/, 'devices'], [/^Blocked accounts/, 'blocked'], [/^My activity/, 'activity'], [/^(How things work|Guides)/, 'guides'],
  [/^Influnet Support/, 'support'], [/^Send feedback\./, 'feedback'], [/^Legal|^Terms of Service$|^Privacy Policy$/, 'legal'], [/^Delete account/, 'delete-account'], [/^Sign out/, 'login'],
  [/^Watch (the guide|how)/, 'verification-guide'], [/^Get my link/, 'verification-guide'],
  // Chat and requests.
  [/^Message|^Open the chat|\. (You: |Yes, I will|Here is)/, 'chat'], [/^Chat options/, 'chat-options'], [/^Attach/, 'chat-send'],
  [/^Accept$/, 'request-accept'], [/^Decline$/, 'request-decline'],
  // Inside a project.
  [/^From start to finish\. Open/, 'project-road'], [/^From start to finish\. Back/, 'back'], [/^More options/, 'project-menu'], [/^Files and receipts/, 'project-files'], [/^Agreement/, 'project-agreement'],
  [/^Change the deal/, 'project-changes'], [/^Ask for a change/, 'project-ask', 'b-project-changes'], [/^Everything that happened/, 'project-activity'], [/^I paid another way/, 'b-paid-other'],
  [/^View project/, 'p-shoot'], [/^Finished$/, 'projects-finished'], [/^Deleted projects/, 'projects-deleted'], [/^Add a project/, 'personal-project'], [/^Add to portfolio/, 'portfolio-add'],
  // Before signing in.
  [/^Skip/, 'role'], [/Log in$|^I already have an account/, 'login'], [/^New here/, 'role'], [/^Forgot password/, 'forgot'], [/^I'm a creator/, 'su-start'], [/^I'm a business/, 'bsu-start'], [/^Tap to continue/, 'welcome'],
  [/^Bottom sheet backdrop/, 'back'],
];

/** Demo people and brands, so no real name or photo is in the prototype. */
export const NAMES = [
  ['Unilateral probe', 'Weekend brunch reel'], ['Pre-launch test: one side alone.', 'One reel for our weekend menu.'], ['probe', 'One reel for our weekend menu.'], ['sid joshi', 'Arjun Nair'],
  ['see www.example.com/a and https://example.com/b?x=1', 'Here is the brief, have a look.'],
  ['Sourav Joshi', 'Arjun Nair'], ['Sourav', 'Arjun'], ['souravjoshi2000', 'arjunnair'], ['souravjoshivlogs', 'arjunnair'], ['souravjoshi', 'arjunnair'],
  ['Masoom Minawala', 'Meera Iyer'], ['Masoom', 'Meera'], ['masoomminawala', 'meeraiyer'],
  ['Nagma Mirajkar', 'Kavya Rao'], ['Nagma', 'Kavya'], ['nagmamirajkar', 'kavyarao'], ['nagmaa', 'kavyarao'],
  ['Nisha Anand', 'Divya Menon'], ['Nisha', 'Divya'], ['nishaanand', 'divyamenon'], ['nishacooksdaily', 'divyamenon'],
  ['Kiran Rathore', 'Rahul Das'], ['Kiran', 'Rahul'], ['kiranruraldiaries', 'rahuldas'], ['kiranrural', 'rahuldas'],
  ['Arjun Menon', 'Vikram Shetty'], ['arjunfitindia', 'vikramshetty'],
  ['Mamaearth', 'Vetri Naturals'], ['mamaearth', 'vetrinaturals'], ['boAt', 'Sonic Loop'], ['boat-lifestyle', 'sonicloop'],
  ['SUGAR Cosmetics', 'Rang Cosmetics'], ['sugarcosmetics', 'rangcosmetics'], ['Wakefit', 'Cloudrest'], ['wakefit', 'cloudrest'],
  ['Plum Goodness', 'Poppy & Fig'], ['plumgoodness', 'poppyandfig'], ['Bewakoof', 'Thread Theory'], ['bewakoof', 'threadtheory'],
  ['Techstellars', 'Brightbox'], ['techstellars', 'brightbox'], ['Kamalesh', 'Rohan'], ['kamalesh', 'rohan'], ['Vimal', 'Kavin'], ['vimal', 'kavin'],
];
/** Whose picture is whose, by demo first name. */
export const FACES = { Arjun: 'av2', Meera: 'av1', Kavya: 'av5', Divya: 'av3', Rahul: 'av6', Vikram: 'av4', Rohan: 'av8', Kavin: 'av8', Sneha: 'av9', Ritika: 'av7' };
