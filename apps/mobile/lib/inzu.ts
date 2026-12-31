/**
 * Inzu, the Influnet mascot: what he says and when. How he looks and moves is in
 * components/inzu.tsx.
 *
 * Rules (owner, 2026-12-31): the app keeps its own design and he comes on top of it. One
 * short line, never a paragraph. In login and sign-up he stays until it is done. Inside the
 * app he talks when a screen opens or someone is stuck, then leaves; left alone he sneaks
 * back in for a look, and in the end he falls asleep. Touch him and he always answers.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

export type InzuMood = 'hello' | 'chat' | 'point' | 'proud' | 'cheer' | 'oops' | 'peek' | 'mail' | 'megaphone' | 'sneak' | 'sleep';

export interface InzuOption {
  label: string;
  onPress: () => void;
}

/** Something to say from the side of the screen. A new `key` brings him in. */
export interface InzuCue {
  key: string;
  mood: InzuMood;
  say: string;
  from?: 'left' | 'right';
  options?: InzuOption[];
}

/** Something to say from the middle of the screen. */
export interface InzuTalkCard {
  mood: InzuMood;
  say: string;
  more?: string;
  options: InzuOption[];
  /** The quiet button under them. */
  later?: string;
}

// ── Being touched ───────────────────────────────────────────────────
// Told directly, not through state: a finger on the screen must not redraw anything.
const listeners = new Set<() => void>();
export const touchInzu = () => listeners.forEach((f) => f());
export function onInzuTouched(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

// ── What this phone has seen ────────────────────────────────────────
type Seen = 'met' | 'ny27';
const KEY = 'influnet.inzu.v2';

export const useInzu = create<{
  /** The admin's switch, and midnight has passed. */
  on: boolean;
  /** Null until read from the phone. */
  seen: Seen[] | null;
  /** Asked for by a tap: "Say hi" in the banner. */
  card: InzuTalkCard | null;
  /** The "New here?" strip is where he would stand. */
  pill: boolean;
}>(() => ({ on: false, seen: null, card: null, pill: false }));

void AsyncStorage.getItem(KEY)
  .then((raw) => {
    const was = raw ? (JSON.parse(raw) as unknown) : [];
    useInzu.setState((s) => ({ seen: [...new Set([...(s.seen ?? []), ...(Array.isArray(was) ? (was as Seen[]) : [])])] }));
  })
  .catch(() => useInzu.setState((s) => ({ seen: s.seen ?? [] })));

export function inzuSeen(...what: Seen[]) {
  const seen = [...new Set([...(useInzu.getState().seen ?? []), ...what])];
  useInzu.setState({ seen });
  AsyncStorage.setItem(KEY, JSON.stringify(seen)).catch(() => {});
}

// ── On or off ───────────────────────────────────────────────────────
/** He arrives at midnight in India, 1 January 2027, on every phone at once: no job has to run for it. */
export const INZU_FROM = Date.UTC(2026, 11, 31, 18, 30);
const ON_KEY = 'influnet.inzu.on';
let allowed = false;
/** The preview app shows him right away; only the live one waits for midnight. */
let early = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function settle() {
  clearTimeout(timer);
  const wait = early ? 0 : INZU_FROM - Date.now();
  useInzu.setState({ on: allowed && wait <= 0 });
  // Already open when he arrives.
  if (allowed && wait > 0 && wait < 86_400_000) timer = setTimeout(settle, wait + 50);
}

void AsyncStorage.getItem(ON_KEY)
  .then((v) => {
    if (v !== '1') return;
    allowed = true;
    settle();
  })
  .catch(() => {});

/** What the admin's switch says (Vendors, "Inzu"). No answer keeps what it said last. */
export function inzuSwitch(on: boolean | undefined, preview = false) {
  if (on === undefined) return;
  early = preview;
  allowed = on;
  AsyncStorage.setItem(ON_KEY, on ? '1' : '0').catch(() => {});
  settle();
}

/** From midnight on 1 January 2027 to the end of the 3rd, in India. */
export const isNewYear = (now = Date.now()) => now >= Date.UTC(2026, 11, 31, 18, 30) && now < Date.UTC(2027, 0, 3, 18, 30);

// ── His lines ───────────────────────────────────────────────────────

/** The first thing waiting on them, in his words, and the detail under it. */
function waitingLine(items: { key: string; title: string; body: string }[], isCreator: boolean) {
  const [first] = items;
  if (!first) return null;
  const more = items.length > 1 ? `, and ${items.length - 1} more` : '';
  if (first.key.startsWith('project-')) return { mood: 'point' as const, say: 'It is your turn!', more: `${first.title}${more}`, brief: `Your turn: ${first.title}` };
  if (first.key === 'proposal') return { mood: 'mail' as const, say: 'You got a proposal!', more: `${first.body}${more}` };
  if (first.key === 'request') return { mood: 'mail' as const, say: isCreator ? 'A brand wrote to you!' : 'A request needs you!', more: `${first.body}${more}` };
  if (first.key === 'messages') return { mood: 'chat' as const, say: 'Someone wrote to you!', more: `${first.title}${more}` };
  return { mood: 'point' as const, say: 'This one needs you!', more: `${first.title}${more}` };
}

/** What he says in the middle of Home when the app opens. Null: he keeps quiet. */
export function openingTalk({ items, name, isCreator, seen, now }: {
  items: { key: string; title: string; body: string }[];
  name: string | null;
  isCreator: boolean;
  seen: Seen[];
  now?: number;
}): (Pick<InzuTalkCard, 'mood' | 'say' | 'more'> & { reveal?: boolean }) | null {
  const party = isNewYear(now) && !seen.includes('ny27');
  const who = name ? `, ${name}` : '';
  // Hello first, on its own. What is waiting comes right after it.
  if (!seen.includes('met')) {
    return { reveal: true, ...(party ? { mood: 'cheer', say: `Happy New Year${who}!`, more: "I'm Inzu, your new companion!" } : { mood: 'hello', say: "Hi, I'm Inzu!", more: 'Need a hand? Just tap me.' }) };
  }
  const line = waitingLine(items, isCreator);
  const brief = line ? ('brief' in line ? line.brief : line.say) : null;
  if (party) return { mood: 'cheer', say: `Happy New Year${who}!`, more: brief ?? 'Have a great 2027!' };
  return line && { mood: line.mood, say: line.say, more: line.more };
}

/** What he says on a sign-up step, from what has been typed so far. */
export function signupCue({ title, name, username, availability, free, onUse, password, otpSent, phoneVerified }: {
  title: string;
  name: string;
  username: string;
  availability: string;
  /** A username that is free. */
  free?: string;
  onUse: (username: string) => void;
  password: string;
  otpSent?: boolean;
  phoneVerified?: boolean;
}): InzuCue | null {
  if (availability === 'taken' && /^(Claim|Tell)/.test(title)) {
    return free
      ? { key: `taken-${username}-${free}`, mood: 'oops', from: 'left', say: `Taken! Try ${free}?`, options: [{ label: 'Use it', onPress: () => onUse(free) }] }
      : { key: `taken-${username}`, mood: 'oops', from: 'left', say: 'Taken! Try another.' };
  }
  if (title.startsWith('First')) {
    const first = name.trim().split(/\s+/)[0];
    return first.length > 1 ? { key: `name-${first}`, mood: 'hello', say: `Nice to meet you, ${first}!` } : { key: 'name', mood: 'chat', say: 'What do fans call you?' };
  }
  if (title.startsWith('Claim')) {
    return availability === 'available' ? { key: `free-${username}`, mood: 'cheer', from: 'left', say: "It's yours!" } : { key: 'claim', mood: 'point', say: 'Pick your own link!' };
  }
  if (title.startsWith('Tell')) {
    return availability === 'available' ? { key: `free-${username}`, mood: 'cheer', from: 'left', say: "It's yours!" } : { key: 'brand', mood: 'hello', say: "What's your brand called?" };
  }
  if (title.startsWith('Create')) return password ? { key: 'password', mood: 'peek', say: "I'm not looking!" } : { key: 'login', mood: 'point', say: 'Now your login!' };
  if (title.startsWith('Verify your')) {
    if (phoneVerified) return { key: 'phone-ok', mood: 'cheer', from: 'left', say: "That's you!" };
    return otpSent ? { key: 'code', mood: 'mail', say: 'Check your messages!' } : { key: 'phone', mood: 'chat', say: "I'll text you a code." };
  }
  if (title.startsWith('Your mobile')) return { key: 'mobile', mood: 'chat', say: "What's your number?" };
  if (title.startsWith('Never')) return { key: 'notify', mood: 'megaphone', say: "I'll shout when someone writes!" };
  if (title.startsWith('Add your')) return { key: 'instagram', mood: 'point', say: 'Show me your Instagram!' };
  if (title.startsWith('Connect')) return { key: 'socials', mood: 'point', say: 'Where do you post?' };
  if (title.startsWith('Confirm')) return { key: 'confirm', mood: 'hello', say: 'Is this you?' };
  if (title.startsWith('What do you')) return { key: 'niche', mood: 'chat', say: 'What do you love making?' };
  if (title.startsWith('What does')) return { key: 'about', mood: 'chat', say: 'Tell me about your brand!' };
  if (title.startsWith('How do you')) return { key: 'style', mood: 'point', say: 'How do you like to work?' };
  if (/^(Where|Your rate)/.test(title)) return { key: 'last', mood: 'proud', say: 'Last one!' };
  return null;
}

export function loginCue({ adding, password, failed }: { adding: boolean; password: string; failed: boolean }): InzuCue {
  if (failed) return { key: 'failed', mood: 'oops', say: 'Hmm, try again!' };
  if (password) return { key: 'password', mood: 'peek', say: "I'm not looking!" };
  return adding ? { key: 'add', mood: 'hello', say: 'One more? Nice!' } : { key: 'back', mood: 'hello', say: "You're back!" };
}
