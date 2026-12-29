// Every article on /blog. Add one here and the list, its page and the sitemap
// pick it up. The honesty rule in DESIGN.md applies: only describe what the
// product does today, and no invented numbers, quotes or creators.

export type Block =
  | { h: string }
  | { p: string }
  | { list: string[] }
  /** Text the reader can copy as it is. */
  | { quote: string };

export type Post = {
  slug: string;
  title: string;
  description: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  minutes: number;
  body: Block[];
};

export const POSTS: Post[] = [
  {
    slug: 'nodm-only-influnet',
    title: '#NoDMOnlyInflunet: why collabs don’t belong in your DMs',
    description: 'What #NoDMOnlyInflunet means, why paid work gets lost in an inbox, and how to move your brand collabs to one link.',
    date: '2026-12-28',
    minutes: 3,
    body: [
      { p: '“DM for collabs” sits in a lot of creator bios. It feels like the easy option. But an inbox was made for friends, and a paid collaboration is work. #NoDMOnlyInflunet is a simple way to keep the two apart: friends in your DMs, brands on Influnet.' },
      { h: 'What goes wrong in the DMs' },
      { list: [
        'Real offers sit between greetings, spam and accounts selling followers. You find them days late, or never.',
        'You can’t tell who is asking. A logo and a brand name are easy to copy.',
        'The details are scattered. The price is in one chat, the date is in a voice note, and the changes came over a call.',
        'When something goes wrong, there is nothing clear to point to.',
      ] },
      { p: 'None of this is your fault. You are trying to run a business inside a chat app.' },
      { h: 'What #NoDMOnlyInflunet means' },
      { p: '#NoDMOnlyInflunet does not mean you stop talking to people. Your DMs stay open for friends and followers. It means one thing: if a brand wants to work with you, it sends a request on Influnet.' },
      { p: 'A request shows you who the business is and what it wants. Our team reviews businesses, and one that has not been approved yet is marked “unverified”, so you always know. If you both want to go ahead, you agree the terms in writing, and the project waits until the advance is confirmed before you start.' },
      { h: 'How to join' },
      { list: [
        'Create your free Influnet profile and connect your socials.',
        'Take “DM for collabs” out of your bio and add your link, influnet.io/yourname.',
        'Post a story or a reel with #NoDMOnlyInflunet so brands know where to go.',
        'When a brand still sends a DM, reply with your link.',
      ] },
      { p: 'Here is a line you can use for your bio today:' },
      { quote: '#NoDMOnlyInflunet\ninflunet.io/yourname' },
      { h: 'If you are a brand' },
      { p: 'It helps you too. A creator with a full inbox may never see your message. A request with your name, your brief and your budget is easier to say yes to than “Hi, collab?”. You can also post an open campaign and let creators apply to you.' },
    ],
  },
  {
    slug: 'how-to-reply-to-a-brand-dm',
    title: 'How to reply when a brand DMs you: 5 messages to copy',
    description: 'Ready replies for “Hi, collab?”, “What’s your price?”, free-product offers, late payments and brands you’re not sure about.',
    date: '2026-12-28',
    minutes: 4,
    body: [
      { p: 'A brand has messaged you. What you send back in the first reply decides how the rest goes. These five replies cover the messages creators get most. Copy them, change the words to sound like you, and swap in your own link.' },
      { h: '“Hi, collab?”' },
      { p: 'There is nothing to say yes to yet. Ask for the details in one go so you don’t spend two days getting them.' },
      { quote: 'Hi! Thanks for reaching out. I take all my collabs on Influnet so nothing gets lost. Please send me a request with your brand, what you need and your budget: influnet.io/yourname' },
      { h: '“What’s your price?”' },
      { p: 'Your price depends on the work. One story and three reels with paid ad rights are not the same job. Ask before you give a number.' },
      { quote: 'Happy to share! It depends on what you need. How many reels, posts or stories, by when, and will you use the video in your ads? Send me those details and I’ll give you a price.' },
      { h: '“We’ll send you free products”' },
      { p: 'Sometimes that’s worth it to you. Often it isn’t. Both answers are fine, as long as you are clear.' },
      { quote: 'Thank you, I like what you make! For reels I work on paid collabs, because each one takes me a day or more to plan, shoot and edit. If you have a budget for this, I’d love to hear it.' },
      { h: 'You’re not sure the brand is real' },
      { p: 'Look for a working website, and ask for an email address on that website’s domain. Never share an OTP or a password, and never pay a “registration fee” to get a collab. A real brand pays you, not the other way round.' },
      { quote: 'Thanks for the message. Before we go ahead, could you share your website and email me from your company address? I check this with every brand I work with.' },
      { h: 'The payment is late' },
      { p: 'Stay polite and be exact. Give the date, the amount and one clear question.' },
      { quote: 'Hi! The reel went live on [date] and the payment of ₹[amount] was due on [date]. I haven’t received it yet. Could you tell me which day it will be sent?' },
      { h: 'Or answer once, and be done' },
      { p: 'All five replies exist because a DM starts with nothing: no name you can check, no brief, no budget. That’s the idea behind #NoDMOnlyInflunet. Put your Influnet link in your bio, and brands start with a request instead of a “hi”. When you agree on a project there, the terms are in writing and it waits for the advance to be confirmed.' },
    ],
  },
  {
    slug: 'what-to-agree-before-a-brand-collab',
    title: 'What to agree with a brand before you start shooting',
    description: 'A short checklist for creators: the work, the dates, the changes, the money and how the brand can use your video.',
    date: '2026-12-28',
    minutes: 3,
    body: [
      { p: 'Most collab problems are not about bad people. They are about something nobody wrote down. Go through this list before you pick up the camera. It takes ten minutes.' },
      { h: 'The work' },
      { list: [
        'Exactly what you will make: how many reels, posts or stories, and about how long each one is.',
        'Where it goes up, and whether it’s a joint post with the brand’s account.',
        'What you must say or show, and what you must not.',
        'Who pays for the product, travel, location or props.',
      ] },
      { h: 'The dates' },
      { list: [
        'When you get the product and the brief.',
        'When you send the first draft.',
        'How quickly the brand replies to it. If they take a week, your posting date should move too.',
        'When it goes live, and how long it has to stay up.',
      ] },
      { h: 'The changes' },
      { p: 'Agree how many rounds of changes are included. Two is a fair place to start. Also agree what counts as a change: a new caption is one, shooting the whole video again because the brief changed is a new job.' },
      { h: 'The money' },
      { list: [
        'The full amount, and whether tax is included.',
        'How much is paid in advance, and that you start after it arrives.',
        'The date the rest is paid. “After the campaign” is not a date.',
        'What happens to the advance if the brand cancels.',
      ] },
      { h: 'How the brand can use your video' },
      { p: 'Posting on your page is one thing. Running your face in paid ads for six months is another, and it is worth more. Write down where the brand can use the video and for how long. If it wants you to stay away from its competitors, agree for how long, and charge for it.' },
      { h: 'Tell your audience' },
      { p: 'Label paid work clearly, for example with the platform’s paid partnership label. India’s advertising standards body, ASCI, asks for this, and your followers will trust you more for it.' },
      { h: 'Keep it all in one place' },
      { p: 'If you agree on the phone, send a message after it that says what you agreed. Better still, don’t do deals in the DMs at all. On Influnet, you and the brand accept the same written terms, and the project waits at each payment stage until that payment is confirmed. That’s what we mean by #NoDMOnlyInflunet.' },
    ],
  },
];

export const postBySlug = (slug: string) => POSTS.find((p) => p.slug === slug);

export const postDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
