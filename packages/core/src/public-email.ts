/**
 * The email a creator chose to show on their public page (migration 307).
 * Off until they say yes: nobody's address is shown because they signed up with it.
 */
export const PUBLIC_EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export const cleanPublicEmail = (text: string) => text.trim().replace(/^mailto:/i, '');
export const isPublicEmail = (text: string) => text.length <= 254 && PUBLIC_EMAIL_RE.test(text);

/** What to fill in for them: the one already in their bio, else the one they sign in with. */
export function suggestPublicEmail(bio?: string | null, loginEmail?: string | null): string {
  // Word by word: one pattern over the whole text takes very long on a strange bio.
  const words = (bio ?? '').split(/[^A-Za-z0-9._%+@-]/).map((w) => (w.endsWith('.') ? w.slice(0, -1) : w));
  return [...words, loginEmail ?? ''].find(isPublicEmail) ?? '';
}

export const PUBLIC_EMAIL_TEXT = {
  title: 'Show your email on your page',
  hint: 'Anyone who opens your page can see it and write to you, without an account.',
  ask: 'Show your email to brands?',
  yes: 'Yes, show it',
  no: 'No, keep it hidden',
  bad: 'That does not look like an email address.',
} as const;
