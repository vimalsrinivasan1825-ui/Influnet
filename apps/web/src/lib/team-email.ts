/**
 * One person, one email, two separate logins: their Influnet account in the app,
 * and their place on the console team.
 *
 * Supabase allows one login per address, so a team login is kept under a tagged
 * form of the same address: `sam@x.com` signs in to the console as
 * `sam+influnet-team@x.com`. Mail to it lands in the same inbox. People never type
 * it: they type their own email, and the sign-in page tries both.
 *
 * They stay separate on purpose. If one login were both, a customer's app
 * session would also satisfy is_admin() in the database.
 *
 * Team accounts made before 2026-12-31 have the plain address and still work.
 */
const TAG = '+influnet-team';

const split = (email: string): [string, string] => {
  const clean = email.trim().toLowerCase();
  const at = clean.lastIndexOf('@');
  return at < 1 ? [clean, ''] : [clean.slice(0, at), clean.slice(at)];
};

export function isTeamEmail(email: string | null | undefined): boolean {
  return !!email && split(email)[0].endsWith(TAG);
}

/** The address a team login is kept under. */
export function teamEmail(email: string): string {
  const [name, domain] = split(email);
  return name.endsWith(TAG) || !domain ? name + domain : name + TAG + domain;
}

/** The address the person knows, for showing and for sending mail. Others come back untouched. */
export function inboxOf(email: string): string {
  if (!isTeamEmail(email)) return email;
  const [name, domain] = split(email);
  return name.slice(0, -TAG.length) + domain;
}

/**
 * The logins to try for what was typed, in order. The password decides which one
 * opens; the order only matters when both have the same password.
 */
export function loginsFor(email: string, team: boolean): string[] {
  const typed = email.trim();
  const tagged = teamEmail(typed);
  return [...new Set(team ? [tagged, typed] : [typed, tagged])];
}
