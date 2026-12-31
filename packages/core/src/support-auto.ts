/**
 * The first answer in Influnet Support, given at once when the question is one we
 * know (migration 291). It uses the same questions as Home's help search, so an
 * answer is written once. No AI: a wrong answer about money or a broken account is
 * worse than waiting, so anything that sounds like a problem goes to a person.
 */
import { findHelp, helpFit, HELP_PLACES, HELP_QUESTIONS, type HelpQuestion } from './app-help';

/** After this many in one conversation the next message always goes to a person. */
export const AUTO_LIMIT = 3;
/** Longer than this is a story, not a question. */
const LONG = 160;

/** Something went wrong, or they want a person. */
const PERSON = [
  /\b(human|person|agent|someone|somebody|executive|manager|call me|callback|call back|contact me|talk to|speak to|your team)\b/,
  /\b(refund|fraud|scam|cheat(ed|ing)?|complain(t|ing)?|legal|police|court|harass(ed|ing|ment)?|abus(e|ive)|threat|hacked|stolen|fake)\b/,
  /\b(error|bug|crash(es|ed|ing)?|broken|fail(s|ed|ing)?|problem|issue|glitch|stuck|wrong|blank|loading|freez(e|es|ing)|hang(s|ing)?)\b/,
  /\b(not|isnt|isn't|doesnt|doesn't|didnt|didn't|cant|can't|cannot|wont|won't|never|unable|still|yet|nothing|no response|already|urgent|asap|pending|deducted|debited|charged|twice|missing|lost|disappeared|removed|rejected|suspended|blocked)\b/,
  /\d{5,}/,
];
/** "Thanks", in the ways people really write it. */
const THANKS = /^(ok(ay)?|k|thanks?( you)?( so much| a lot)?|thank u|thx|tq|ty|got it|great|perfect|super|nice|cool|done|it works?( now)?|solved|fine|👍|🙏|❤️|😊)([\s,.!]*(ok(ay)?|thanks?( you)?|got it|bro|sir|mam|madam|team|👍|🙏|❤️|😊))*[\s.!]*$/iu;

/** "I need a project", what new creators write most. Next to each other, so "cancel my project" is not it. */
const WANTS_WORK = /\b(need|want|give|get|getting|find|provide|send|looking for|any|required?)\s+(me\s+|a\s+|an\s+|more\s+|some\s+|new\s+|any\s+|the\s+|paid\s+|good\s+|brands?\s+|first\s+)*(projects?|collabs?|collaborations?|campaigns?|brands?|deals?|promotions?|works?)\b/;
/** Below this much overlap we would be guessing. */
const SURE = 0.6;

/** These say what an account does for everyone. The rest of the list is written for creators. */
const BRAND_KEYS = new Set(['quiet', 'missing', 'switch', 'signout', 'devices', 'delete', 'block']);
/** Never answered by itself: it is the way to a person. */
const NEVER = new Set(['human']);

export type SupportPlan = { kind: 'answer'; question: HelpQuestion } | { kind: 'thanks' } | { kind: 'person' };

export function planSupportReply(
  message: string,
  opts: { role: string | null; category: string; /** Keys of the automatic answers already given here. */ given: readonly string[]; /** A person from the team has written here. */ withPerson: boolean },
): SupportPlan {
  const said = message.trim();
  if (opts.withPerson) return { kind: 'person' };
  if (opts.given.length && THANKS.test(said)) return { kind: 'thanks' };
  const plain = said.toLowerCase().replace(/’/g, "'");
  if (opts.category === 'bug' || said.length > LONG || opts.given.length >= AUTO_LIMIT || PERSON.some((p) => p.test(plain))) return { kind: 'person' };
  const work = WANTS_WORK.test(plain);
  const question = work ? HELP_QUESTIONS.find((q) => q.key === 'work') : findHelp(said)?.answer;
  // Its words, "project" and "brand", are in half of all questions: only when nothing else is said.
  if (!question || (!work && helpFit(said, question) < (question.key === 'work' ? 1 : SURE)) || NEVER.has(question.key) || opts.given.includes(question.key)) return { kind: 'person' };
  if (opts.role !== 'influencer' && !BRAND_KEYS.has(question.key)) return { kind: 'person' };
  return { kind: 'answer', question };
}

/** As one message, so an app without the buttons still shows all of it. */
export const supportAnswerText = (q: HelpQuestion): string =>
  `${q.steps.length > 1 ? q.steps.map((s, i) => `${i + 1}. ${s}`).join('\n') : q.steps[0]}\n\nDid not help? Just write again, and a person from our team will answer.`;

/** Where the button under an automatic answer goes. Null for an answer this app does not know. */
export function supportAnswerPlace(key: string | null | undefined): { label: string; href: string } | null {
  const q = HELP_QUESTIONS.find((x) => x.key === key);
  if (!q) return null;
  const place = HELP_PLACES[q.to];
  return { label: `Open ${place.title.replace(/^(Your|What) /, (w) => w.toLowerCase())}`, href: place.href };
}

/** The buttons belong to the newest message only, while nobody has taken over. */
export const showsAnswerButtons = (last: { from_admin: boolean; auto_key?: string | null } | undefined, chat: { solved?: boolean; wait?: string | null } | null | undefined): boolean =>
  !!last?.from_admin && !!last.auto_key && !chat?.solved && !chat?.wait;
