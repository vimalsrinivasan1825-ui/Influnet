/**
 * Checking that a business is real (migration 301). The rule is in
 * packages/core/src/business-proof.ts; this is the storage, the files and the
 * messages around it.
 *
 * Both tables and the bucket are closed to every login, so `userId` must be the
 * signed-in person's own, or one an admin route has already checked.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  businessCheckDue, businessProofs, businessStep, dueDay, isRealWebsite, normalizeSocialHandle, PROOF_FILE_TYPES, PROOF_MAX_BYTES, PROOF_TEXT, paperLabel,
  type BusinessCheck, type BusinessPaper, type ProofFileType, type ProofKind,
} from '@influnet/core';
import { deliverEmail } from '@/lib/email/policy';
import { notifyUser } from '@/lib/notify';
import { pushOutcome, type PushAttempt } from '@/lib/push-outcome';
import { serviceRoleClient } from '@/lib/supabase/service';
import { tellTeam } from '@/lib/tell-team';

export const BUSINESS_PROOFS = 'business-proofs';
export const BUSINESS_CHECK_LINK = '/dashboard/business-check';
const PIN_MINUTES = 15;

/** A refusal with words for the person, and the status to send it with. */
export class CheckRefusal extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const db = (): SupabaseClient => {
  const client = serviceRoleClient();
  if (!client) throw new CheckRefusal(503, 'This is not available right now. Please try again later.');
  return client;
};
const must = <T>({ data, error }: { data: T; error: unknown }): T => {
  if (error) throw error;
  return data;
};

const FACTS = 'user_id, company_name, approval_status, gst_number, website, instagram_handle, facebook_handle, linkedin_handle, verification_email, email_verified';
const CHECK = 'user_id, status, sent_at, due_at, decided_at, fix_note, fix_kinds, asked_at, asked_count';
const PROOF = 'user_id, kind, paper_type, file_type, latitude, longitude, map_location, created_at';

interface Facts {
  user_id: string; company_name: string | null; approval_status: string; gst_number: string | null; website: string | null;
  instagram_handle: string | null; facebook_handle: string | null; linkedin_handle: string | null; verification_email: string | null; email_verified: boolean | null;
}
interface CheckRow {
  user_id: string; status: string; sent_at: string | null; due_at: string | null; decided_at: string | null; fix_note: string | null; fix_kinds: string[];
  asked_at: string | null; asked_count: number;
}
interface ProofRow {
  user_id: string; kind: 'paper' | 'photo' | 'place'; paper_type: string | null; file_type: string | null; latitude: number | null; longitude: number | null;
  map_location: string | null; created_at: string;
}

function view(f: Facts, c: CheckRow | undefined, proofs: ProofRow[]): BusinessCheck & { decided_at: string | null } {
  const of = (kind: ProofRow['kind']) => proofs.find((p) => p.kind === kind);
  const paper = of('paper'), photo = of('photo'), place = of('place');
  const { done, email, enough, more } = businessProofs({
    ...f, confirmed_email: f.email_verified ? f.verification_email : null, paper: !!paper, photo: !!photo, place: !!place,
  });
  const file = (p: ProofRow) => (p.file_type === 'application/pdf' ? 'PDF' : 'Picture');
  return {
    step: businessStep(f.approval_status, c?.status),
    enough, more, done, email,
    details: { gst_number: f.gst_number, website: f.website, instagram_handle: f.instagram_handle, facebook_handle: f.facebook_handle, linkedin_handle: f.linkedin_handle },
    paper: paper ? { type: paper.paper_type as BusinessPaper, file: file(paper), added_at: paper.created_at } : null,
    photo: photo ? { file: file(photo), added_at: photo.created_at } : null,
    place: place ? { latitude: place.latitude, longitude: place.longitude, map_location: place.map_location, added_at: place.created_at } : null,
    sent_at: c?.sent_at ?? null,
    due_at: c?.due_at ?? null,
    decided_at: c?.decided_at ?? null,
    fix_note: c?.fix_note ?? null,
    fix_kinds: (c?.fix_kinds ?? []) as ProofKind[],
  };
}

async function load(userId: string) {
  const sb = db();
  const [facts, check, proofs] = await Promise.all([
    sb.from('business_profiles').select(FACTS).eq('user_id', userId).maybeSingle(),
    sb.from('business_checks').select(CHECK).eq('user_id', userId).maybeSingle(),
    sb.from('business_proofs').select(PROOF).eq('user_id', userId),
  ]);
  const f = must(facts) as Facts | null;
  if (!f) throw new CheckRefusal(404, 'We could not find your business. Please finish signing up first.');
  return { facts: f, state: view(f, (must(check) as CheckRow | null) ?? undefined, must(proofs) as ProofRow[]) };
}

export async function businessCheckState(userId: string): Promise<BusinessCheck> {
  const { decided_at: _own, ...state } = (await load(userId)).state;
  return state;
}

/** Nothing changes while the team is looking, so what they saw is what they decide on. */
async function mustBeOpen(userId: string) {
  const now = await load(userId);
  if (now.state.step === 'verified') throw new CheckRefusal(409, 'Your business is already verified.');
  if (now.state.step === 'sent') throw new CheckRefusal(409, 'We are checking what you sent. To change something, take it back first.');
  return now;
}

export interface CheckDetails { gst_number?: string; website?: string; instagram_handle?: string; facebook_handle?: string; linkedin_handle?: string }

export async function saveDetails(userId: string, input: CheckDetails): Promise<void> {
  await mustBeOpen(userId);
  const next: Record<string, string | null> = {};
  if (input.gst_number !== undefined) next.gst_number = input.gst_number || null;
  if (input.website !== undefined) {
    if (input.website && !isRealWebsite(input.website)) throw new CheckRefusal(400, 'Enter a website, for example yourcompany.com');
    next.website = input.website || null;
  }
  for (const net of ['instagram', 'facebook', 'linkedin'] as const) {
    const raw = input[`${net}_handle`];
    if (raw === undefined) continue;
    const handle = normalizeSocialHandle(net, raw);
    if (raw.trim() && !handle) throw new CheckRefusal(400, `That does not look like ${net === 'instagram' ? 'an Instagram' : net === 'facebook' ? 'a Facebook' : 'a LinkedIn'} page. Type the name or paste the link.`);
    next[`${net}_handle`] = handle;
  }
  if (!Object.keys(next).length) throw new CheckRefusal(400, 'Nothing to save.');
  must(await db().from('business_profiles').update({ ...next, updated_at: new Date().toISOString() }).eq('user_id', userId));
}

/** A one-time place to put one file. We pick the folder and the name. */
export async function startUpload(userId: string, type: ProofFileType): Promise<{ path: string; upload_url: string }> {
  await mustBeOpen(userId);
  const path = `${userId}/${randomUUID()}.${PROOF_FILE_TYPES[type]}`;
  const { data, error } = await db().storage.from(BUSINESS_PROOFS).createSignedUploadUrl(path);
  if (error || !data) throw error ?? new Error('no upload address');
  return { path, upload_url: data.signedUrl };
}

/** What the file really is, from its first bytes. A name or a label can say anything. */
export function realFileType(b: Uint8Array): ProofFileType | null {
  const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && text(1, 4) === 'PNG') return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  // Some scanners put a few bytes before the mark; readers accept it in the first 1024.
  if (text(0, 1024).includes('%PDF-')) return 'application/pdf';
  return null;
}

async function readFile(path: string): Promise<{ type: ProofFileType; size: number }> {
  const { data, error } = await db().storage.from(BUSINESS_PROOFS).download(path);
  if (error || !data) throw new CheckRefusal(400, 'The file did not arrive. Please try again.');
  const bytes = new Uint8Array(await data.arrayBuffer());
  const type = realFileType(bytes);
  if (!type || bytes.length > PROOF_MAX_BYTES) {
    await db().storage.from(BUSINESS_PROOFS).remove([path]);
    throw new CheckRefusal(400, 'We could not open that file. Send a clear photo (JPG or PNG) or a PDF, up to 10 MB.');
  }
  return { type, size: bytes.length };
}

/** Takes away every file in the person's folder that nothing points at any more. */
async function sweepFiles(userId: string, keep: string[]): Promise<void> {
  const sb = db();
  for (;;) {
    const { data, error } = await sb.storage.from(BUSINESS_PROOFS).list(userId, { limit: 100 });
    if (error) throw error;
    const old = (data ?? []).map((f) => `${userId}/${f.name}`).filter((p) => !keep.includes(p));
    if (!old.length) return;
    const gone = await sb.storage.from(BUSINESS_PROOFS).remove(old);
    if (gone.error) throw gone.error;
    if ((data ?? []).length < 100) return;
  }
}

/** Every file of an account that is being deleted. Throws when one could not be removed. */
export const removeBusinessFiles = (userId: string) => sweepFiles(userId, []);

async function sweepUnused(userId: string) {
  const rows = must(await db().from('business_proofs').select('file_path').eq('user_id', userId).not('file_path', 'is', null)) as { file_path: string }[];
  // A failed clean-up leaves a private file behind, which the next save takes away.
  await sweepFiles(userId, rows.map((r) => r.file_path)).catch((e) => console.error('[business-check] clean-up failed:', e?.message));
}

export async function saveFile(userId: string, kind: 'paper' | 'photo', path: string, paperType: BusinessPaper | null): Promise<void> {
  if (!new RegExp(`^${userId}/[0-9a-f-]{36}\\.(jpg|png|webp|pdf)$`).test(path)) throw new CheckRefusal(400, 'The file did not arrive. Please try again.');
  if (kind === 'paper' && !paperType) throw new CheckRefusal(400, 'Choose which paper this is.');
  await mustBeOpen(userId);
  const { type, size } = await readFile(path);
  if (kind === 'photo' && type === 'application/pdf') {
    await db().storage.from(BUSINESS_PROOFS).remove([path]);
    throw new CheckRefusal(400, 'Send a photo here, not a PDF.');
  }
  must(await db().from('business_proofs').upsert(
    { user_id: userId, kind, paper_type: kind === 'paper' ? paperType : null, file_path: path, file_type: type, file_size: size, created_at: new Date().toISOString() },
    { onConflict: 'user_id,kind' },
  ));
  await sweepUnused(userId);
}

export type PlaceInput = { latitude: number; longitude: number; accuracy?: number } | { map_location: string };

export async function savePlace(userId: string, place: PlaceInput): Promise<void> {
  await mustBeOpen(userId);
  const row = 'map_location' in place
    ? { latitude: null, longitude: null, accuracy_m: null, map_location: place.map_location }
    : { latitude: place.latitude, longitude: place.longitude, accuracy_m: place.accuracy == null ? null : Math.min(Math.round(place.accuracy), 1_000_000), map_location: null };
  must(await db().from('business_proofs').upsert({ user_id: userId, kind: 'place', ...row, created_at: new Date().toISOString() }, { onConflict: 'user_id,kind' }));
}

export async function removeProof(userId: string, kind: 'paper' | 'photo' | 'place'): Promise<void> {
  await mustBeOpen(userId);
  must(await db().from('business_proofs').delete().eq('user_id', userId).eq('kind', kind));
  if (kind !== 'place') await sweepUnused(userId);
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
export const isPinToken = (t: string) => /^[A-Za-z0-9_-]{32}$/.test(t);

/**
 * The installed app cannot ask the phone where it is, but the phone's browser can.
 * So the app opens a page there, which this token lets save one pin, once.
 */
export async function startPin(userId: string): Promise<string> {
  await mustBeOpen(userId);
  const token = randomBytes(24).toString('base64url');
  must(await db().from('business_checks').upsert(
    { user_id: userId, pin_hash: hash(token), pin_expires_at: new Date(Date.now() + PIN_MINUTES * 60_000).toISOString(), updated_at: new Date().toISOString() },
    { onConflict: 'user_id' },
  ));
  return `/office-pin/${token}`;
}

export async function pinOwner(token: string): Promise<string | null> {
  if (!isPinToken(token)) return null;
  const row = must(await db().from('business_checks').select('user_id').eq('pin_hash', hash(token)).gt('pin_expires_at', new Date().toISOString()).maybeSingle());
  return (row as { user_id: string } | null)?.user_id ?? null;
}

export async function usePin(token: string, place: PlaceInput): Promise<void> {
  const userId = await pinOwner(token);
  if (!userId) throw new CheckRefusal(404, 'This page has expired. Go back to Influnet and open it again.');
  await savePlace(userId, place);
  must(await db().from('business_checks').update({ pin_hash: null, pin_expires_at: null }).eq('user_id', userId).eq('pin_hash', hash(token)));
}

export async function sendForChecking(userId: string): Promise<void> {
  const { facts, state } = await mustBeOpen(userId);
  if (!state.enough) throw new CheckRefusal(409, state.more === 1 ? 'Add one more thing, or one registration paper.' : 'Add one registration paper, or any two of the others.');
  if (state.step === 'fix') {
    const asked = Date.parse(state.decided_at ?? '') || 0;
    const fresh = (k: ProofKind) => (k === 'paper' || k === 'photo' || k === 'place' ? Date.parse(state[k]?.added_at ?? '') > asked : state.done[k]);
    const left = state.fix_kinds.find((k) => !fresh(k));
    if (left) throw new CheckRefusal(409, `We still need this from you: ${PROOF_TEXT[left].label}.`);
  }
  const sent = new Date();
  const due = businessCheckDue(sent).toISOString();
  const row = { status: 'sent', sent_at: sent.toISOString(), due_at: due, pin_hash: null, pin_expires_at: null, updated_at: sent.toISOString() };
  const sb = db();
  must(await sb.from('business_checks').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true }));
  // Two taps, or two phones: only the one that changes the row tells anybody.
  const changed = must(await sb.from('business_checks').update(row).eq('user_id', userId).neq('status', 'sent').select('user_id')) as unknown[];
  if (!changed.length) return;

  const name = facts.company_name || 'A business';
  await tellTeam('approvals', 'A business sent its details', `${name} is waiting to be checked. We promised an answer by ${dueDay(due)}.`, { type: 'verification' });
  await deliverEmail({
    userId, templateId: 'business_check_sent', dedupeKey: `business_check_sent:${userId}:${row.sent_at}`,
    data: { businessName: facts.company_name || 'your business', dueDay: dueDay(due), checkUrl: BUSINESS_CHECK_LINK },
  }).catch((e) => console.error('[business-check] receipt not sent:', e));
}

/** To change something after sending. It leaves the team's list until it is sent again. */
export async function takeBack(userId: string): Promise<void> {
  must(await db().from('business_checks').update({ status: 'open', due_at: null, updated_at: new Date().toISOString() }).eq('user_id', userId).eq('status', 'sent'));
}

// ── For the console ──────────────────────────────────────────────────────────

/** Everything the team needs next to each business. Files and places are only said to be there: openProof() shows them. */
export async function checksForTeam(ids: string[]) {
  if (!ids.length) return new Map<string, unknown>();
  const sb = db();
  const pages = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  const parts = await Promise.all(pages.map(async (some) => {
    const [facts, checks, proofs] = await Promise.all([
      sb.from('business_profiles').select(FACTS).in('user_id', some),
      sb.from('business_checks').select(CHECK).in('user_id', some),
      sb.from('business_proofs').select(PROOF).in('user_id', some),
    ]);
    const c = must(checks) as CheckRow[], p = must(proofs) as unknown as ProofRow[];
    return (must(facts) as Facts[]).map((f) => {
      const row = c.find((x) => x.user_id === f.user_id);
      const { details: _shown, place, ...state } = view(f, row, p.filter((x) => x.user_id === f.user_id));
      return [f.user_id, { ...state, place: place && { added_at: place.added_at }, asked_at: row?.asked_at ?? null, asked_count: row?.asked_count ?? 0 }] as const;
    });
  }));
  return new Map<string, unknown>(parts.flat());
}

/** A link for one look at one file. It stops working after a minute. */
export async function openProof(userId: string, kind: 'paper' | 'photo' | 'place'): Promise<{ url: string; label: string; accuracy_m?: number | null }> {
  const row = must(await db().from('business_proofs').select('file_path, paper_type, latitude, longitude, accuracy_m, map_location').eq('user_id', userId).eq('kind', kind).maybeSingle()) as
    { file_path: string | null; paper_type: string | null; latitude: number | null; longitude: number | null; accuracy_m: number | null; map_location: string | null } | null;
  if (!row) throw new CheckRefusal(404, 'They have not sent this, or took it back.');
  if (!row.file_path) return { url: row.map_location ?? `https://www.google.com/maps?q=${row.latitude},${row.longitude}`, label: PROOF_TEXT.place.label, accuracy_m: row.accuracy_m };
  const { data, error } = await db().storage.from(BUSINESS_PROOFS).createSignedUrl(row.file_path, 60);
  if (error || !data) throw error ?? new Error('no link');
  return { url: data.signedUrl, label: kind === 'paper' ? paperLabel(row.paper_type) : PROOF_TEXT.photo.label };
}

export async function askForFix(userId: string, note: string, kinds: ProofKind[]): Promise<void> {
  const { facts, state } = await load(userId);
  if (state.step === 'verified') throw new CheckRefusal(409, 'This business is already approved.');
  const now = new Date().toISOString();
  must(await db().from('business_checks').upsert(
    { user_id: userId, status: 'fix', due_at: null, decided_at: now, fix_note: note, fix_kinds: kinds, updated_at: now }, { onConflict: 'user_id' },
  ));
  await notifyUser({
    userId, type: 'verification', title: 'One thing to fix', body: note, link: BUSINESS_CHECK_LINK,
    email: {
      templateId: 'business_check_fix', dedupeKey: `business_check_fix:${userId}:${now}`,
      data: { businessName: facts.company_name || 'your business', note, items: kinds.map((k) => PROOF_TEXT[k].label), checkUrl: BUSINESS_CHECK_LINK },
    },
  });
}

/** The badge creators see. Only when something was really sent and checked; a removed badge stays off (269). */
export async function giveBadge(userId: string): Promise<void> {
  must(await db().from('profiles').update({ verification_status: 'verified', updated_at: new Date().toISOString() }).eq('id', userId).eq('role', 'business_owner').neq('verification_status', 'verified'));
}

export type AskResult = { user_id: string; name: string; left_out?: string;
  /** What happened to the phone notification, in one sentence. */
  push: string | null; push_reached: boolean;
  /** 'sent', or why no email went out. */
  mailed: string | null };

/** Words of the message that asks for what is missing. The same on the phone and in the email. */
export function askText(name: string, state: Pick<BusinessCheck, 'enough' | 'more' | 'done'>) {
  const have = (['gst', 'online', 'place', 'photo'] as const).filter((k) => state.done[k]).map((k) => PROOF_TEXT[k].label);
  const need = state.enough
    ? 'You have already given us enough. Open the page and press Send.'
    : state.more === 1
      ? `We already have one detail from you. Add one registration paper, or just one more detail.`
      : 'Send one registration paper, or any two other details.';
  return {
    title: `Get ${name} verified`,
    body: `${need} We check within 1 or 2 business days. Then you can start your campaigns.`,
    need, have,
  };
}

/** Said instead of asking, when the emails would be held back. */
export const noEmailRoom = (r: { left: number; used: number; limit: number }) =>
  `Nobody was asked. ${r.used} emails went out in the last 24 hours and the limit is ${r.limit}, so there is room for ${r.left} more. Choose fewer, raise the limit, or try later.`;

/**
 * Asks one business for what is missing. `dry` only says who would be reached.
 * Nobody is asked twice in three days, and nobody who cannot use it is asked.
 */
export async function askForProof(userId: string, opts: { dry: boolean; test: boolean }): Promise<AskResult> {
  const sb = db();
  const [{ facts, state }, person, hushed, row] = await Promise.all([
    load(userId),
    sb.from('profiles').select('is_test_user').eq('id', userId).maybeSingle(),
    sb.rpc('account_suspended', { p_user: userId }),
    sb.from('business_checks').select('asked_at, asked_count').eq('user_id', userId).maybeSingle(),
  ]);
  const name = facts.company_name?.trim() || 'your business';
  const out = (left_out: string): AskResult => ({ user_id: userId, name, left_out, push: null, push_reached: false, mailed: null });
  const asked = must(row) as { asked_at: string | null; asked_count: number } | null;
  if (must(hushed)) return out('Account suspended');
  if ((must(person) as { is_test_user: boolean | null } | null)?.is_test_user && !opts.test) return out('Test account');
  if (state.step === 'verified') return out('Already approved');
  if (state.step === 'rejected') return out('Rejected before');
  if (state.step === 'sent') return out('Already sent us their details');
  if (asked?.asked_at && Date.now() - Date.parse(asked.asked_at) < 3 * 24 * 3600_000 && !opts.test) return out('Asked less than 3 days ago');
  if (opts.dry) return { user_id: userId, name, push: null, push_reached: false, mailed: null };

  // Written first, and only if nobody else just did: two people pressing the button send one message.
  const now = new Date().toISOString();
  must(await sb.from('business_checks').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true }));
  let claim = sb.from('business_checks').update({ asked_at: now, asked_count: (asked?.asked_count ?? 0) + 1, updated_at: now }).eq('user_id', userId);
  claim = asked?.asked_at ? claim.eq('asked_at', asked.asked_at) : claim.is('asked_at', null);
  if (!(must(await claim.select('user_id')) as unknown[]).length) return out('Asked less than 3 days ago');

  const words = askText(name, state);
  let push: PushAttempt[] | null = null;
  await notifyUser({ userId, type: 'verification', title: words.title, body: words.body, link: BUSINESS_CHECK_LINK, inline: true, onPush: (sent) => { push = sent; } });
  const mail = await deliverEmail({
    userId, templateId: 'business_check_ask', dedupeKey: `business_check_ask:${userId}:${now}`,
    data: { businessName: name, need: words.need, have: words.have, checkUrl: BUSINESS_CHECK_LINK },
  }).catch(() => ({ sent: false as const, reason: 'send_failed' as const }));
  const said = await pushOutcome(push);
  return { user_id: userId, name, push: said, push_reached: said.startsWith('Google or Apple accepted'), mailed: mail.sent ? 'sent' : mail.reason };
}
