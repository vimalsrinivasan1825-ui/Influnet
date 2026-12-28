/** What stopped a signup after the login was made, and can be put right on /signup/finish. */
const FIXABLE = ['phone_unverified', 'no_social_handle', 'username_taken'];
export const canFinishSignup = (reason: unknown) => FIXABLE.includes(String(reason));

/** False only when the server says the 30-minute phone confirmation ran out. */
export async function phoneStillGood(phone: string, token: string | null): Promise<boolean> {
  if (!token) return true;
  try {
    const res = await fetch('/api/phone-otp/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, token }),
    });
    const data = await res.json();
    return !(res.ok && data.valid === false);
  } catch {
    return true;
  }
}

export const PHONE_EXPIRED = 'Your phone code ran out while you were signing up. Send a new one to finish.';
