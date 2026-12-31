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
  /** Filled by withPlanDates (migration 281): what they paid, per month of what it bought. */
  plan_monthly_paise?: number | null;
  /** Filled by withPlanDates (migration 203): first order of the current Pro run. */
  plan_started_at?: string | null;
  /** When the last Pro run ran out, for someone no longer Pro. */
  plan_cancelled_at?: string | null;
}

/** One row from public.tcc_deleted_facts() (migration 203). */
export interface DeletedFacts {
  id: string;
  role: string;
  updated_at: string;
  deleted_at: string;
  registered_at: string | null;
  last_active_at: string | null;
  city: string | null;
}

/**
 * Every record field this API fills when Influnet has the value, for /meta.
 * Influnet records no pincode or acquisition source, so they are not listed.
 */
export const SUPPORTED_FIELDS = [
  'name', 'phone', 'alt_phone', 'email', 'business_name', 'customer_type', 'city', 'state',
  'preferred_language', 'registered_at', 'last_active_at', 'app_version', 'platform',
  'onboarding.stage', 'onboarding.completed', 'onboarding.last_error',
  'usage.primary_count', 'usage.secondary_count', 'usage.last_action_at',
  'plan.name', 'plan.is_paid', 'plan.started_at', 'plan.renews_at', 'plan.cancelled_at', 'plan.monthly_value',
  'payment_due', 'open_tickets', 'account_status', 'deleted_at',
] as const;

export const ENDPOINTS = ['meta', 'customers', 'customers/{id}', 'customers/lookup', 'stats/daily'] as const;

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
  // The first of the customer's languages that TCC can route a call by.
  const language = Array.isArray(f.languages)
    ? (f.languages.find((l): l is string => typeof l === 'string' && TCC_LANGUAGES.includes(l)) ?? null)
    : null;
  const sub = f.subscription;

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
    preferred_language: language,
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
          started_at: iso(f.plan_started_at),
          renews_at: sub && !sub.cancel_at_period_end ? iso(sub.current_period_end) : null,
          cancelled_at: null,
          // A year for Rs 999 is Rs 83.25 a month. Given free: null.
          monthly_value: money(f.plan_monthly_paise ?? null, f.price_currency),
        }
      : {
          name: 'Free',
          is_paid: false,
          started_at: null,
          renews_at: null,
          cancelled_at: iso(f.plan_cancelled_at),
          monthly_value: null,
        },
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

/** A deleted account: id and dates only. Influnet keeps no name, phone or email for it. */
export function toDeletedStub(d: DeletedFacts) {
  return {
    id: d.id,
    app: 'influnet',
    name: null,
    phone: null,
    alt_phone: null,
    email: null,
    business_name: null,
    customer_type: d.role === 'business_owner' ? 'Business owner' : 'Influencer',
    city: text(d.city),
    state: null,
    pincode: null,
    preferred_language: null,
    registered_at: iso(d.registered_at),
    last_active_at: iso(d.last_active_at),
    app_version: null,
    platform: null,
    acquisition_source: null,
    onboarding: null,
    usage: null,
    plan: null,
    payment_due: null,
    open_tickets: [],
    account_status: 'deleted',
    updated_at: iso(d.updated_at),
    deleted_at: iso(d.deleted_at),
  };
}

/** Facts from either function: deleted stubs carry deleted_at. */
export function isDeleted(r: CustomerFacts | DeletedFacts): r is DeletedFacts {
  return 'deleted_at' in r && !('phone' in r);
}
