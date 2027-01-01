/**
 * Is a reel still on Instagram, and what does its caption say?
 *
 * Asks the address websites use to show an Instagram post inside their own page. It
 * needs no login and costs nothing. The ordinary page of a reel is no use for this: it
 * answers 200 for everything, also for a reel that is gone.
 *
 * The one rule that matters: "I could not tell" is never "gone". Somebody loses free Pro
 * over this answer, so only Instagram's own "No Media Match" counts, and only while a
 * post that certainly exists is found at the same moment (`instagramAnswers`).
 */
export type ReelLook =
  | { state: 'up'; owner: string | null; caption: string | null; takenAt: string | null }
  | { state: 'gone' }
  | { state: 'unknown'; why: string };

const ASK = 'https://www.instagram.com/api/v1/oembed/?url=';
const TIMEOUT_MS = 12_000;
/** Two of the most liked posts there are. One of them being found is enough. */
const KNOWN_POSTS = ['BsOGulcndj-', 'CmUv48DLvxd'];
/** When Instagram began numbering: the first bits of a post's number are its time. */
const INSTAGRAM_START = 1_314_220_021_721;

/** The time inside a post's number, as Instagram gives it: "1949525278281554174_1001". */
export function postTime(mediaId: unknown): string | null {
  const id = /^(\d{10,20})(?:_\d+)?$/.exec(typeof mediaId === 'string' ? mediaId : '')?.[1];
  if (!id) return null;
  const at = Number(BigInt(id) >> BigInt(23)) + INSTAGRAM_START;
  return at < Date.now() + 86_400_000 ? new Date(at).toISOString() : null;
}

/** What one answer means. Pure, so every odd answer can be tested. */
export function readAnswer(status: number, body: unknown): ReelLook {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  if (status === 404 && b.message === 'No Media Match') return { state: 'gone' };
  if (status === 200 && text(b.media_id)) return { state: 'up', owner: text(b.author_name), caption: text(b.title), takenAt: postTime(b.media_id) };
  return { state: 'unknown', why: `answer ${status}` };
}

export async function lookAtReel(code: string): Promise<ReelLook> {
  if (!/^[A-Za-z0-9_-]{5,40}$/.test(code)) return { state: 'unknown', why: 'not a code' };
  try {
    const res = await fetch(`${ASK}${encodeURIComponent(`https://www.instagram.com/reel/${code}/`)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store', redirect: 'manual',
    });
    return readAnswer(res.status, await res.json().catch(() => null));
  } catch (error) {
    return { state: 'unknown', why: error instanceof Error ? error.name : 'no answer' };
  }
}

/** Asked before believing any "gone": does Instagram find a post that is surely there? */
export async function instagramAnswers(): Promise<boolean> {
  for (const code of KNOWN_POSTS) if ((await lookAtReel(code)).state === 'up') return true;
  return false;
}
