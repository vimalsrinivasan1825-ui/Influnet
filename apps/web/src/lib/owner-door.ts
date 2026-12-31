/**
 * The developer login opens on one Mac, with its fingerprint (migration 275).
 *
 * The Mac's chip holds a key that never leaves it. The server keeps the public half,
 * asks a new question each time, and marks THIS sign-in as open for 12 hours when the
 * answer is right. is_admin() reads the same mark, so the database refuses too.
 *
 * Keys that sync between devices (iCloud Keychain, Google Password Manager) are
 * refused: they would open the login anywhere that account is signed in.
 */
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { originFromHeaders } from './site';

export const OPEN_HOURS = 12;

export type DoorProblem = 'fingerprint_required' | 'fingerprint_setup_required';
export const DOOR_MESSAGES: Record<DoorProblem, string> = {
  fingerprint_required: 'Use the fingerprint on your Mac to open the console.',
  fingerprint_setup_required: 'Register this Mac to continue. After that, this login opens only here.',
};
/** `openedAt`: when this sign-in last had a fingerprint, in milliseconds; 0 when it is not open. */
export type Door = { mac: boolean; open: boolean; openedAt: number };

/** Throws when it cannot be read: a door nobody can check stays shut. */
export async function readDoor(sb: any, userId: string, sessionId: string | null): Promise<Door> {
  const { data, error } = await sb.rpc('owner_door', { p_user: userId, p_session: sessionId });
  if (error) throw error;
  return { mac: data?.mac === true, open: data?.open === true, openedAt: Date.parse(data?.opened_at ?? '') || 0 };
}

/** What the fingerprint is tied to. One key for every influnet.io address. */
export function relyingParty(h: Headers): { origin: string; id: string } {
  const origin = originFromHeaders(h);
  const host = new URL(origin).hostname;
  return { origin, id: host === 'influnet.io' || host.endsWith('.influnet.io') ? 'influnet.io' : host };
}

export class DoorError extends Error {}

async function ask(sb: any, userId: string, sessionId: string, kind: 'register' | 'open', challenge: string) {
  const { error } = await sb.from('owner_challenges').upsert({
    session_id: sessionId, user_id: userId, kind, challenge, expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
  });
  if (error) throw error;
}

/** The question asked of this sign-in. Taken out as it is read, so an answer works once. */
async function takeQuestion(sb: any, userId: string, sessionId: string, kind: 'register' | 'open'): Promise<string> {
  const { data, error } = await sb.from('owner_challenges').delete()
    .eq('session_id', sessionId).eq('user_id', userId).select('kind, challenge, expires_at');
  if (error) throw error;
  const q = data?.[0];
  if (!q || q.kind !== kind || Date.parse(q.expires_at) < Date.now()) throw new DoorError('That took too long. Please try again.');
  return q.challenge;
}

async function open(sb: any, userId: string, sessionId: string) {
  const { error } = await sb.from('owner_unlocks').upsert({
    session_id: sessionId, user_id: userId, opened_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + OPEN_HOURS * 3_600_000).toISOString(),
  });
  if (error) throw error;
}

async function theMac(sb: any, userId: string) {
  const { data, error } = await sb.from('owner_devices').select('credential_id, public_key, counter').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data as { credential_id: string; public_key: string; counter: number } | null;
}

export async function registerOptions(sb: any, user: { id: string; email?: string }, sessionId: string, h: Headers) {
  const options = await generateRegistrationOptions({
    rpName: 'Influnet developer',
    rpID: relyingParty(h).id,
    userName: user.email ?? 'developer',
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    // 'discouraged' keeps the key in this Mac's chip instead of offering to sync it.
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'discouraged', userVerification: 'required' },
  });
  await ask(sb, user.id, sessionId, 'register', options.challenge);
  return options;
}

export async function register(
  sb: any, userId: string, sessionId: string, h: Headers, response: RegistrationResponseJSON, name: string, replacing: boolean,
) {
  const expectedChallenge = await takeQuestion(sb, userId, sessionId, 'register');
  const { origin, id } = relyingParty(h);
  const result = await verifyRegistrationResponse({
    response, expectedChallenge, expectedOrigin: origin, expectedRPID: id, requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified || !result.registrationInfo) throw new DoorError('The fingerprint could not be checked. Please try again.');
  const { credential, credentialDeviceType, credentialBackedUp } = result.registrationInfo;
  if (credentialDeviceType !== 'singleDevice' || credentialBackedUp) {
    throw new DoorError('That key would be copied to your other devices. Use Chrome, and when it asks where to save it, choose this device or your Chrome profile, not iCloud Keychain or Google Password Manager.');
  }
  const row = {
    user_id: userId, credential_id: credential.id, public_key: Buffer.from(credential.publicKey).toString('base64url'),
    counter: credential.counter, name, created_at: new Date().toISOString(), last_used_at: new Date().toISOString(),
  };
  if (replacing) {
    // Whatever the last Mac opened is closed with it.
    const { error } = await sb.from('owner_unlocks').delete().eq('user_id', userId);
    if (error) throw error;
  }
  // Without `replacing` a second Mac is refused by the primary key, also at the same moment.
  const { error } = replacing ? await sb.from('owner_devices').upsert(row) : await sb.from('owner_devices').insert(row);
  if (error?.code === '23505') throw new DoorError('A Mac is already registered for this login.');
  if (error) throw error;
  await open(sb, userId, sessionId);
}

export async function openOptions(sb: any, userId: string, sessionId: string, h: Headers) {
  const mac = await theMac(sb, userId);
  if (!mac) throw new DoorError('No Mac is registered yet.');
  const options = await generateAuthenticationOptions({
    rpID: relyingParty(h).id, userVerification: 'required',
    // 'internal' only: no offer to use a phone or a security key instead.
    allowCredentials: [{ id: mac.credential_id, transports: ['internal'] }],
  });
  await ask(sb, userId, sessionId, 'open', options.challenge);
  return options;
}

export async function openWith(sb: any, userId: string, sessionId: string, h: Headers, response: AuthenticationResponseJSON) {
  const expectedChallenge = await takeQuestion(sb, userId, sessionId, 'open');
  const mac = await theMac(sb, userId);
  const { origin, id } = relyingParty(h);
  const wrong = new DoorError('This is not the Mac this login belongs to, or the fingerprint did not match.');
  if (!mac || response.id !== mac.credential_id) throw wrong;
  const result = await verifyAuthenticationResponse({
    response, expectedChallenge, expectedOrigin: origin, expectedRPID: id, requireUserVerification: true,
    credential: { id: mac.credential_id, publicKey: new Uint8Array(Buffer.from(mac.public_key, 'base64url')), counter: Number(mac.counter) },
  }).catch(() => null);
  if (!result?.verified || result.authenticationInfo.credentialDeviceType !== 'singleDevice') throw wrong;
  const { error } = await sb.from('owner_devices')
    .update({ counter: result.authenticationInfo.newCounter, last_used_at: new Date().toISOString() }).eq('user_id', userId);
  if (error) throw error;
  await open(sb, userId, sessionId);
}
