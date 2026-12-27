/**
 * What /api/home and the role's dashboard send, and the money figure worked out
 * from them. Shared by Home and the detail screen its cards open (app/insights.tsx),
 * so a card and the page behind it can never show different numbers.
 */
import type { RailCampaign } from '@/components/home-campaigns-rail';
import type { VerificationSummary } from '@/components/verification-status-card';
import type { TrendPoint } from '@/components/ui';

/** One proposal or request waiting on this person. `id` is what a tap opens. */
export interface Waiting {
  id: string;
  partner: string | null;
  partner_id: string | null;
  budget: number | null;
}

/** One active project, with the API's verdict on whose move it is. */
export interface OngoingProject {
  id: string;
  title: string;
  status: string;
  current_stage: string;
  flow_key?: string | null;
  budget: number | null;
  updated_at: string;
  partner: string | null;
  my_side: 'business' | 'creator';
  /** 'you' — actionable now. 'them' — waiting. 'none' — finished. */
  turn: 'you' | 'them' | 'none';
  /** Short imperative for whoever the turn belongs to. */
  next_action: string;
  /** Days since anything happened on this project. */
  idle_days: number;
  /**
   * The current stage's sign-off state; null on a stage that leaves by another
   * exit. Absent on an older backend, which falls back to the stage kind.
   */
  signoff?: { mine_at: string | null; theirs_at: string | null } | null;
}

/**
 * The figures that answer "how is it actually going?" — computed server-side
 * in /api/home from rows it already had, so this costs no extra round trip.
 */
interface HomeAnalytics {
  month: {
    current: number;
    previous: number;
    /** Null when last month was zero — a percentage off nothing is not insight. */
    delta_pct: number | null;
    label: string;
  };
  avg_deal_size: number | null;
  /** Active work grouped into Setup / Production / Review / Payment. */
  phases: { label: string; value: number }[];
  /** Active projects nobody has touched in a week or more, worst first. */
  stalled: { id: string; title: string; partner: string | null; idle_days: number; turn: string }[];
  funnel: {
    received: number;
    accepted: number;
    /** Absent on an older backend. `waiting` has no answer yet; `not_opened` of those was never read. */
    waiting?: number | null;
    on_hold?: number | null;
    not_opened?: number | null;
    declined?: number | null;
    completed: number;
    accept_rate: number | null;
    completion_rate: number | null;
  };
}

/** Who has been looking. Null when the backend cannot read it — see /api/home. */
interface HomeAttention {
  profile_views: number;
  profile_views_prior: number;
  profile_views_delta_pct: number | null;
  /** Distinct brands, all time. Null for a business account. */
  business_viewers: number | null;
  window_days: number;
}

/**
 * Thirty days of daily counts per tile, oldest first — the sparkline data.
 *
 * Absent entirely on an older backend, which is why every read below goes
 * through `series?.x` and StatCard treats undefined as "draw no chart" rather
 * than "draw a flat line". A flat line is a claim about the data; no line is
 * the truth, which is that this deploy cannot tell us.
 */
interface HomeSeries {
  window_days: number;
  /** Null — not zero-filled — when the view table could not be read. */
  profile_views: number[] | null;
  requests: number[];
  projects_started: number[];
  completed: number[];
}

/** Clicks OUT of the public profile, by destination. */
interface HomeReach {
  people: number;
  clicks: number;
  delta_pct: number | null;
  channels: { link_type: string; clicks: number; people: number }[];
  window_days: number;
}

/** Settled and outstanding money, in rupees. */
interface HomeMoney {
  earned: number;
  /**
   * The most recent settled payment, named — the first-payment milestone card
   * reads this for its body. Absent on an older backend. See /api/home.
   */
  last_payment?: { amount: number; partner: string | null } | null;
  pending: number;
  windows: { week: number; month: number; year: number };
  /**
   * False when nothing has ever settled through the platform. The trend chart
   * falls back to agreed budgets in that case, and this is what lets the card
   * say so instead of calling budgets "earnings".
   */
  settled_payments_exist: boolean;
}

/**
 * Only what Home reads. The endpoint still returns the social snapshot, the
 * audience split and the reviews — Profile is what renders those now, and
 * listing them here again invites them back onto this screen.
 */
export interface HomePayload {
  role: string;
  profile: {
    name: string;
    location: string | null;
    verified: boolean;
    verification_status: string;
    /**
     * The full verification picture, added so Home can tell "you have a task"
     * apart from "we're still scoring you". Absent on an older backend — every
     * reader below tolerates undefined and falls back to the `verified` bit.
     */
    verification?: VerificationSummary;
  };
  /**
   * The public-facing record, read here for exactly one purpose: deciding which
   * setup steps are already done (see buildSetupSteps). Both roles' shapes are
   * optional on every field because this is the one place Home reads a profile
   * it does not own the schema of.
   */
  public_profile?: {
    username?: string | null;
    bio?: string | null;
    niche?: string[] | null;
    instagram_handle?: string | null;
    youtube_handle?: string | null;
    industry?: string | null;
    website?: string | null;
    approval_status?: string | null;
    /** 1, 5 or 10: top percent by Instagram followers. */
    follower_rank?: number | null;
    /** Their Instagram bio was read and does not carry our line. */
    bio_line_missing?: boolean;
    /** Followers across every linked account. */
    total_followers?: number | null;
    /** Every linked account, biggest first. Absent on an older backend. */
    connected_socials?: { platform: string; followers: number | null }[] | null;
    /** Accounts brands cannot see until they are proven. */
    unverified_socials?: string[] | null;
  } | null;
  ongoing: OngoingProject[];
  /** Who is waiting, by name. Absent on an older backend: the counts stand alone. */
  waiting?: { proposals: Waiting[]; requests: Waiting[] } | null;
  /** All absent on an older backend; every reader below tolerates that. */
  analytics?: HomeAnalytics;
  attention?: HomeAttention | null;
  series?: HomeSeries | null;
  reach?: HomeReach | null;
  money?: HomeMoney | null;
  counts: {
    ongoing: number;
    completed: number;
    your_turn: number;
    awaiting_me: number;
    awaiting_them: number;
    pending_requests: number;
  };
}

/** The two role dashboards differ only in what they name the same two series. */
interface DashboardPayload {
  stats?: { pipeline_value?: number; completed_value?: number };
  earnings_trend?: { week: string; amount: number }[];
  /** The business route's key is `spend`; `amount` is kept for older payloads. */
  weekly_spend?: { week: string; spend?: number; amount?: number }[];
  /**
   * Per-counterparty buckets, `{ period, s0, s1, …, other }` — calendar months
   * because Home asks with ?range=month. Summed across keys for the money card.
   */
  earnings_by_brand?: Record<string, number | string>[];
  request_breakdown?: { name: string; value: number }[];
  pipeline_data?: { name: string; value: number }[];
}

export interface HomeData {
  home: HomePayload;
  dashboard: DashboardPayload | null;
  /**
   * Live campaigns for the rail. Empty array and null mean different things and
   * are both handled: empty means the board really has nothing (the section is
   * removed), null means the request failed and the section is removed too —
   * but only the section, never the screen.
   */
  campaigns: RailCampaign[] | null;
}

export interface MoneySummary {
  /** Six calendar months, oldest first; the last is the current month. */
  months: TrendPoint[];
  /** False until a payment has settled: the series is then agreed value. */
  settled: boolean;
  pending: number;
  /** Agreed value of the projects still running. */
  inProgress: number;
  /** Is there any money story to tell at all? */
  any: boolean;
}

export function moneySummary(data: HomeData | null | undefined): MoneySummary {
  const dashboard = data?.dashboard;
  const money = data?.home.money ?? null;
  const weekly = dashboard?.earnings_trend ?? dashboard?.weekly_spend ?? [];
  // Older backends ignore ?range and send no per-brand buckets; the weekly
  // series stands in there. `spend`, not `amount`, is the business route's key.
  const months: TrendPoint[] = dashboard?.earnings_by_brand?.length
    ? dashboard.earnings_by_brand.map((row) => ({
        label: String(row.period ?? ''),
        value: Object.entries(row).reduce((sum, [k, v]) => (k === 'period' ? sum : sum + (Number(v) || 0)), 0),
      }))
    : weekly.map((w) => ({ label: w.week, value: Number(('spend' in w ? w.spend : undefined) ?? w.amount) || 0 }));
  const settled = money?.settled_payments_exist ?? false;
  const inProgress = dashboard?.stats?.pipeline_value ?? 0;
  return { months, settled, pending: money?.pending ?? 0, inProgress, any: settled || inProgress > 0 || months.some((m) => m.value > 0) };
}
