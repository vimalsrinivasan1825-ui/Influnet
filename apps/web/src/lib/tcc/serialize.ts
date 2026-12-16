/**
 * Database facts → the TCC customer record.
 *
 * Every field is named here on purpose. Nothing is spread from a database row,
 * so a column added later cannot reach TCC by accident.
 */

import { INDIAN_STATES } from '@influnet/core';

export const ONBOARDING_STAGES = [
  { stage: 'registered', label: 'Signed up' },
  { stage: 'profile_completed', label: 'Completed profile' },
  { stage: 'social_linked', label: 'Linked social account' },
  { stage: 'first_campaign', label: 'First campaign created or applied' },
  { stage: 'first_collaboration', label: 'First collaboration completed' },
] as const;

export const CUSTOMER_TYPES = ['Influencer', 'Business owner'];
export const USAGE_LABELS = { primary_count: 'Campaigns', secondary_count: 'Collaborations done' };

/** The app languages TCC can route a call by. */
const TCC_LANGUAGES = ['Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Hindi', 'Bengali', 'English'];

/** One row from public.tcc_customer_facts() (migration 202). */
export interface CustomerFacts {
  id: string;
  role: 'influencer' | 'business_owner';
  updated_at: string;
  registered_at: string;
  phone: string;
  alt_phone: string | null;
  email: string | null;
  profile_name: string | null;
  contact_name: string | null;
  company_name: string | null;
  username: string | null;
  city: string | null;
  state: string | null;
  languages: unknown;
  last_active_at: string | null;
  app_version: string | null;
  platform: string | null;
  profile_completed: boolean;
  social_linked: boolean;
  onboarding_completed: boolean;
  primary_count: number;
  secondary_count: number;
  last_action_at: string | null;
  is_pro: boolean;
  subscription: {
    tier: string;
    status: string;
    current_period_end: string | null;
    grace_until: string | null;
    cancel_at_period_end: boolean;
  } | null;
  price_paise: number | null;
  price_currency: string | null;
  open_tickets: { id: string; subject: string; status: string; created_at: string }[];
  payment_failed_at: string | null;
}

const text = (v: string | null | undefined): string | null => (v?.trim() ? v.trim() : null);

export const iso = (v: string | null | undefined): string | null =>
  v ? new Date(v).toISOString() : null;

/** YYYY-MM-DD as the customer would read it in India. */
const istDate = (v: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(v));

function money(paise: number | null, currency: string | null) {
  return paise && paise > 0 ? { amount: paise / 100, currency: currency || 'INR' } : null;
}

function onboardingStage(f: CustomerFacts): string {
  if (f.secondary_count > 0) return 'first_collaboration';
  if (f.primary_count > 0) return 'first_campaign';
  if (f.social_linked) return 'social_linked';
  if (f.profile_completed) return 'profile_completed';
  return 'registered';
}

/** Only creators pay, so only creators can have something due. */
export function paymentDue(f: CustomerFacts, now = Date.now()) {
  const sub = f.subscription;
  const amount = money(f.price_paise, f.price_currency);
  if (f.role !== 'influencer' || !sub || sub.tier !== 'pro' || !amount) return null;
  if (sub.cancel_at_period_end || !sub.current_period_end) return null;

  const periodEnded = Date.parse(sub.current_period_end) <= now;
  const inGrace = !!sub.grace_until && Date.parse(sub.grace_until) > now;
  let status: 'upcoming' | 'overdue' | 'expired';
  switch (sub.status) {
    case 'active':
    case 'authenticated':
      status = periodEnded ? 'overdue' : 'upcoming';
      break;
    case 'pending':
      status = 'overdue';
      break;
    case 'halted':
      status = inGrace ? 'overdue' : 'expired';
      break;
    case 'completed':
      status = 'expired';
      break;
    default:
      // cancelled, created, inactive: nothing is being asked of them.
      return null;
  }
  return { amount, due_date: istDate(sub.current_period_end), status };
}

export function toCustomer(f: CustomerFacts) {
  const business = f.role === 'business_owner';
  const companyName = business ? text(f.company_name) : null;
  const name = business
    ? (text(f.contact_name) ?? text(f.profile_name) ?? companyName ?? text(f.username))
    : (text(f.profile_name) ?? text(f.username));
  const state = text(f.state);
  const language = Array.isArray(f.languages) ? f.languages[0] : null;
  const sub = f.subscription;
  const price = money(f.price_paise, f.price_currency);

  return {
    id: f.id,
    app: 'influnet',
    // `name` is required by TCC. An account with no name anywhere is rare.
    name: name ?? 'Influnet user',
    phone: f.phone,
    alt_phone: f.alt_phone,
    email: text(f.email),
    business_name: companyName,
    customer_type: business ? 'Business owner' : 'Influencer',
    city: text(f.city),
    state: state && INDIAN_STATES.includes(state) ? state : null,
    pincode: null,
    preferred_language:
      typeof language === 'string' && TCC_LANGUAGES.includes(language) ? language : null,
    registered_at: iso(f.registered_at),
    last_active_at: iso(f.last_active_at),
    app_version: text(f.app_version),
    platform: ['android', 'ios', 'web'].includes(f.platform ?? '') ? f.platform : null,
    acquisition_source: null,
    onboarding: {
      stage: onboardingStage(f),
      completed: f.onboarding_completed,
      last_error: f.payment_failed_at
        ? {
            code: 'payment_failed',
            message: 'A project payment did not go through.',
            at: iso(f.payment_failed_at),
          }
        : null,
    },
    usage: {
      primary_count: f.primary_count,
      secondary_count: f.secondary_count,
      last_action_at: iso(f.last_action_at),
    },
    plan: f.is_pro
      ? {
          name: 'Pro',
          is_paid: true,
          started_at: null,
          renews_at: sub && !sub.cancel_at_period_end ? iso(sub.current_period_end) : null,
          monthly_value: price,
        }
      : { name: 'Free', is_paid: false, started_at: null, renews_at: null, monthly_value: null },
    payment_due: paymentDue(f),
    open_tickets: f.open_tickets.map((t) => ({
      id: t.id,
      subject: t.subject,
      status: t.status,
      created_at: iso(t.created_at),
      // Influnet has no SLA rule.
      sla_breached: false,
    })),
    account_status: 'active',
    updated_at: iso(f.updated_at),
    deleted_at: null,
  };
}
