/**
 * What a business can send so that we can check it is real, and what is enough
 * (migration 301). One registration paper, or any two other things. Being enough
 * only means a person on our team can look: nothing here verifies anybody.
 *
 * The app, the website, the console and the server all read the rule from here.
 */
import { emailDomainMatch } from './email-domain';
import { normalizeSocialHandle } from './social-networks';
import { isValidGstin, isValidWebsite } from './validators';

export const BUSINESS_PAPERS = [
  { key: 'gst', label: 'GST certificate', hint: 'From the GST portal' },
  { key: 'udyam', label: 'Udyam certificate', hint: 'For small businesses (MSME)' },
  { key: 'shop', label: 'Shop licence', hint: 'From your city or state' },
  { key: 'fssai', label: 'FSSAI licence', hint: 'If you sell food' },
  { key: 'company', label: 'Company registration', hint: 'Private limited or LLP' },
  { key: 'trade', label: 'Trade licence', hint: 'From your city' },
  { key: 'partnership', label: 'Partnership deed', hint: 'For a partnership firm' },
] as const;
export type BusinessPaper = (typeof BUSINESS_PAPERS)[number]['key'];
export const paperLabel = (key: string | null | undefined) => BUSINESS_PAPERS.find((p) => p.key === key)?.label ?? 'Registration paper';

/** What we ask for, in this order. A confirmed company email counts too, but it has its own screen. */
export const PROOF_KINDS = ['paper', 'gst', 'online', 'place', 'photo'] as const;
export type ProofKind = (typeof PROOF_KINDS)[number];
export const PROOF_TEXT: Record<ProofKind, { label: string; hint: string }> = {
  paper: { label: 'Registration paper', hint: 'GST, Udyam, shop licence or another' },
  gst: { label: 'GST number', hint: '15 letters and numbers' },
  online: { label: 'Instagram or website', hint: 'The page of your business' },
  place: { label: 'Office or shop location', hint: 'One pin on the map, shared once' },
  photo: { label: 'Photo of your shop or office', hint: 'With the name board in view' },
};

export const BUSINESS_RULE = 'Send one registration paper, or any two of the others. You do not need to send everything.';
export const BUSINESS_PRIVACY = 'Only our team sees this. Creators never do. Please do not send Aadhaar, PAN or any other personal ID.';
export const BUSINESS_WAIT = 'We check within 1 or 2 business days.';

export const PROOF_FILE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' } as const;
export type ProofFileType = keyof typeof PROOF_FILE_TYPES;
export const PROOF_MAX_BYTES = 10 * 1024 * 1024;

/** What is known about a business. Files and places are only said to be there. */
export interface BusinessProofFacts {
  company_name?: string | null;
  gst_number?: string | null;
  website?: string | null;
  instagram_handle?: string | null;
  facebook_handle?: string | null;
  linkedin_handle?: string | null;
  /** The address they proved with a code, and nothing else. */
  confirmed_email?: string | null;
  paper?: boolean;
  place?: boolean;
  photo?: boolean;
}

/** Some people typed their email in the website box, and "name@gmail.com" parses as a website. */
export const isRealWebsite = (v: string | null | undefined): boolean => !!v?.trim() && !v.includes('@') && isValidWebsite(v);

export function businessProofs(f: BusinessProofFacts) {
  const done: Record<ProofKind, boolean> = {
    paper: !!f.paper,
    gst: !!f.gst_number && isValidGstin(f.gst_number),
    online:
      isRealWebsite(f.website) ||
      !!normalizeSocialHandle('instagram', f.instagram_handle) ||
      !!normalizeSocialHandle('facebook', f.facebook_handle) ||
      !!normalizeSocialHandle('linkedin', f.linkedin_handle),
    place: !!f.place,
    photo: !!f.photo,
  };
  const email = !!f.confirmed_email && emailDomainMatch({ companyName: f.company_name, website: isRealWebsite(f.website) ? f.website : null, email: f.confirmed_email }).matches;
  const others = [done.gst, done.online, done.place, done.photo, email].filter(Boolean).length;
  return {
    done,
    email,
    enough: done.paper || others >= 2,
    /** How many of the "any two" are still needed. */
    more: done.paper ? 0 : Math.max(0, 2 - others),
    missing: PROOF_KINDS.filter((k) => !done[k]),
  };
}

export type BusinessStep = 'open' | 'sent' | 'fix' | 'verified' | 'rejected';

/** approval_status decides; the check only says what happens while it waits. */
export function businessStep(approval: string | null | undefined, check: string | null | undefined): BusinessStep {
  if (approval === 'approved') return 'verified';
  if (check === 'sent' || check === 'fix') return check;
  return approval === 'rejected' ? 'rejected' : 'open';
}

const IST = 5.5 * 3600_000;
const DAY = 24 * 3600_000;

/** When we promised an answer: 7 in the evening, India time, of the second working day after. */
export function businessCheckDue(sent: Date): Date {
  let day = Math.floor((sent.getTime() + IST) / DAY);
  for (let left = 2; left > 0; ) {
    day++;
    const weekday = new Date(day * DAY).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return new Date(day * DAY + 19 * 3600_000 - IST);
}

/** "Tuesday 5 January", in India, whatever the phone's own clock says. */
export function dueDay(due: string | null | undefined): string | null {
  if (!due || Number.isNaN(Date.parse(due))) return null;
  const d = new Date(Date.parse(due) + IST);
  const week = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${week[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
}

/** For the team: is the promise kept, close, or broken? */
export function dueState(due: string | null | undefined, now = Date.now()): 'late' | 'today' | 'ok' | null {
  if (!due) return null;
  const at = Date.parse(due);
  if (at <= now) return 'late';
  return Math.floor((at + IST) / DAY) === Math.floor((now + IST) / DAY) ? 'today' : 'ok';
}

/** The words for each step: the card, the top of the screen and the button. */
export function businessStepText(s: { step: BusinessStep; due_at?: string | null; fix_note?: string | null; enough?: boolean }): { title: string; body: string; button: string } {
  switch (s.step) {
    case 'verified':
      return { title: 'Your business is verified', body: 'You can now post campaigns too, and creators see that you are verified.', button: 'Create a campaign' };
    case 'sent': {
      const day = dueDay(s.due_at);
      return { title: 'We are checking your business', body: day ? `You will hear from us by ${day}. You can already send requests and start projects.` : BUSINESS_WAIT, button: 'See what you sent' };
    }
    case 'fix':
      return { title: 'One thing to fix', body: s.fix_note || 'We need something else from you.', button: 'Fix it' };
    case 'rejected':
      return { title: 'We could not verify your business', body: 'Send a registration paper or other details and we will look again.', button: 'Send details' };
    default:
      return s.enough
        ? { title: 'Ready to send', body: `You have given us enough. Send it, and ${BUSINESS_WAIT.charAt(0).toLowerCase()}${BUSINESS_WAIT.slice(1)}`, button: 'Send for checking' }
        : { title: 'Get your business verified', body: 'You need this only to post campaigns. You can already send requests and start projects.', button: 'Verify my business' };
  }
}

const MAP_HOSTS = ['maps.app.goo.gl', 'goo.gl', 'maps.google.com', 'maps.google.co.in', 'www.google.com', 'google.com', 'www.google.co.in', 'google.co.in', 'g.co', 'maps.apple.com', 'maps.apple'];

/** A link copied from Google or Apple Maps, or null. */
export function mapLink(raw: string | null | undefined): string | null {
  const v = raw?.trim().match(/https?:\/\/\S+/i)?.[0] ?? (raw?.trim() ? `https://${raw.trim()}` : '');
  try {
    const u = new URL(v);
    if (!MAP_HOSTS.includes(u.hostname.toLowerCase()) || v.length > 500) return null;
    if (/(^|\.)google\.|^goo\.gl$|^g\.co$/.test(u.hostname) && !u.hostname.startsWith('maps.') && !/^\/maps/.test(u.pathname)) return null;
    u.protocol = 'https:';
    return u.pathname.length > 1 || u.search ? u.toString() : null;
  } catch {
    return null;
  }
}

/** GET /api/business-check. Files are described, never linked. */
export interface BusinessCheck {
  step: BusinessStep;
  enough: boolean;
  more: number;
  done: Record<ProofKind, boolean>;
  /** A confirmed email on the company's own domain: counts as one. */
  email: boolean;
  details: Pick<BusinessProofFacts, 'gst_number' | 'website' | 'instagram_handle' | 'facebook_handle' | 'linkedin_handle'>;
  paper: { type: BusinessPaper; file: string; added_at: string } | null;
  photo: { file: string; added_at: string } | null;
  place: { latitude: number | null; longitude: number | null; map_location: string | null; added_at: string } | null;
  sent_at: string | null;
  due_at: string | null;
  fix_note: string | null;
  /** What the team asked to have again. Each has to be new before it can be sent. */
  fix_kinds: ProofKind[];
}
