/**
 * The written agreement of a project. One side picks a template, sends it, and the
 * other side agrees to it. Both are kept as ordinary posts on the project's first
 * step (project_stage_entries), so who said what and when comes from the server's
 * own author and time, and an older app or the website shows it as plain text.
 *
 * Plain-words templates, not legal advice: Influnet is not a party to the deal.
 */
import type { MomentProject } from './project-moment';

export interface AgreementTemplate { key: string; name: string; about: string; clauses: { title: string; body: string }[] }

const CHANGES = { title: 'Changes', body: 'Two rounds of changes are included. More rounds are agreed separately.' };
const LABEL = { title: 'Paid label', body: 'The post is clearly marked as a paid partnership.' };
const CANCEL = { title: 'If plans change', body: 'Either side can ask to cancel in Influnet. Work already done is paid for fairly.' };
const PRIVATE = { title: 'Keep it private', body: 'Prices, unreleased products and drafts are not shared with anyone else.' };

export const AGREEMENT_TEMPLATES: AgreementTemplate[] = [
  { key: 'video', name: 'Reel or video', about: 'For a paid reel, short or video', clauses: [
    CHANGES, { title: 'Where it can be used', body: 'The brand can repost the work on its own social pages for 6 months. Paid ads need a separate yes.' },
    { title: 'How long it stays up', body: 'The post stays on the creator\'s page for at least 90 days.' }, LABEL, CANCEL, PRIVATE] },
  { key: 'review', name: 'Product review', about: 'The creator tries a product and says what they think', clauses: [
    { title: 'Honest opinion', body: 'The creator gives an honest opinion. The brand can correct facts, but not the opinion.' },
    { title: 'The product', body: 'The brand sends the product at its own cost. The creator keeps it unless both agree otherwise.' }, CHANGES, LABEL, CANCEL, PRIVATE] },
  { key: 'event', name: 'Event or visit', about: 'The creator comes to a store, launch or event', clauses: [
    { title: 'Travel and stay', body: 'The brand books and pays for travel and stay.' },
    { title: 'The day', body: 'The date, place and hours are agreed in the chat at least 3 days before.' },
    { title: 'If the date moves', body: 'A new date is agreed together. Costs already paid are covered by the side that moved it.' }, LABEL, CANCEL, PRIVATE] },
  { key: 'content', name: 'Content for the brand', about: 'Photos or videos the brand posts itself', clauses: [
    { title: 'Who can use it', body: 'After the full payment, the brand can use the work on its website, social pages and ads for 12 months.' },
    { title: 'The creator\'s name', body: 'The creator can show the work in their portfolio.' }, CHANGES, CANCEL, PRIVATE] },
];

const HEAD = 'INFLUNET AGREEMENT';
const YES = 'I agree to the agreement';

/** The deal itself, always from the project's own terms so the two can never differ when it is written. */
export function agreementTerms(p: MomentProject): { title: string; body: string }[] {
  const money = (n: unknown) => `₹${Number(n).toLocaleString('en-IN')}`;
  const pay = p.is_barter ? 'No money is paid. The exchange is as agreed in the project.'
    : Number(p.budget) > 0 ? `${money(p.budget)} in total${Number(p.advance_amount) > 0 ? `, with ${money(p.advance_amount)} paid in advance` : ''}.` : 'To be agreed in the project.';
  const due = p.due_date ? new Date(`${p.due_date.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
  return [
    { title: 'The work', body: p.deliverables?.trim() || p.title },
    { title: 'The payment', body: pay },
    ...(due ? [{ title: 'The date', body: `Ready by ${due}.` }] : []),
  ];
}

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

export function writeAgreement(a: { name: string; project: string; brand: string; creator: string; clauses: { title: string; body: string }[] }): string {
  return [HEAD, flat(a.name), `Project: ${flat(a.project)}`, `Between: ${flat(a.brand)} (brand) and ${flat(a.creator)} (creator)`, '',
    ...a.clauses.filter((c) => c.body.trim()).map((c, i) => `${i + 1}. ${flat(c.title)}: ${flat(c.body)}`)].join('\n');
}

export interface AgreementPost { id: string; body: string | null; created_at: string; author: { id: string; name?: string | null } | null }
export interface Agreement<E extends AgreementPost = AgreementPost> {
  entry: E;
  name: string;
  between: string;
  clauses: { title: string; body: string }[];
  /** The other side's yes, once it came. */
  yes: E | null;
}

export const isAgreementPost = (body: string | null | undefined) => !!body && (body.startsWith(`${HEAD}\n`) || body.startsWith(YES));
const ref = (id: string) => id.replace(/-/g, '').slice(0, 8);
export const agreementYes = (id: string) => `${YES} (ref ${ref(id)}).`;

/** Every agreement on a project, newest first. Only the newest one counts. `entries` come oldest first. */
export function readAgreements<E extends AgreementPost>(entries: E[]): Agreement<E>[] {
  return entries.filter((e) => e.body?.startsWith(`${HEAD}\n`)).map((entry) => {
    const [, name = 'Agreement', , between = '', ...rest] = entry.body!.split('\n');
    const clauses = rest.map((l) => /^\d+\. ([^:]+): (.+)$/.exec(l)).filter((m) => m !== null).map((m) => ({ title: m[1], body: m[2] }));
    // A yes only counts from the other person, after it was sent.
    const yes = entries.find((e) => e.body === agreementYes(entry.id) && !!e.author?.id && !!entry.author?.id && e.author.id !== entry.author.id && e.created_at >= entry.created_at) ?? null;
    return { entry, name, between: between.replace(/^Between: /, ''), clauses, yes };
  }).reverse();
}
