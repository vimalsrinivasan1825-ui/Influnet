/**
 * The morning card for Teams. It is read by people who do not write software,
 * so it carries plain words and figures: no names, emails or error text.
 */
import { money, type Currency } from './math';
import type { Row, State } from './readers';

const STATE: Record<State, string> = {
  working: 'Working',
  problem: 'Problem',
  could_not_check: 'Could not check',
  not_set_up: 'Not set up here',
  off: 'Switched off by us',
};
const ADVICE = { fine: 'fine', soon: 'recharge soon', now: 'recharge now', none: 'nothing to recharge' } as const;

export const needsAttention = (r: Row) => r.state === 'problem' || r.state === 'could_not_check' || r.advice === 'now' || r.advice === 'soon';

/** Never claims "all working" about a service that was not looked at. */
export function overall(rows: Row[]): string {
  const attention = rows.filter(needsAttention).length;
  const unseen = rows.filter((r) => r.state === 'not_set_up').length;
  const rest = unseen ? ` ${unseen} cannot be checked yet.` : '';
  if (attention) return `${attention} ${attention === 1 ? 'needs' : 'need'} attention.${rest}`;
  return unseen ? `Everything checked is working.${rest}` : 'All services working.';
}

export function monthTotal(rows: Row[]): string {
  const totals = new Map<Currency, number>();
  for (const r of rows) if (r.cost) totals.set(r.cost.currency, (totals.get(r.cost.currency) ?? 0) + r.cost.amount);
  const missing = rows.filter((r) => !r.cost && r.state !== 'off').map((r) => r.name);
  const sum = [...totals].map(([currency, amount]) => money(amount, currency)).join(' + ');
  const counted = rows.filter((r) => r.cost).map((r) => r.name);
  return [
    sum ? `Expected cost this month: about ${sum}, for ${counted.join(', ')}.` : 'Expected cost this month: not available.',
    missing.length ? `Not in that figure: ${missing.join(', ')}.` : null,
  ].filter(Boolean).join(' ');
}

function facts(r: Row): string {
  // A service that was not read says only why.
  if (r.state === 'not_set_up' || r.state === 'could_not_check') return r.note ?? '';
  const advice = `Advice: ${r.advice ? ADVICE[r.advice] : 'not available'}`;
  // A service that gives no figures says it once, not four times.
  const line = (r.left ?? r.spent ?? r.monthEnd ?? r.lasts) === undefined
    ? `Balance and use: not available · ${advice}`
    : [
      `Left: ${r.left ?? 'not available'}`,
      `Spent: ${r.spent ?? 'not available'}`,
      `By month end: ${r.monthEnd ?? 'not available'}`,
      `Days left: ${r.lasts ?? 'not available'}`,
      advice,
    ].join(' · ');
  return r.note ? `${line}\n\n${r.note}` : line;
}

export interface Summary {
  title: string;
  dateLabel: string;
  overall: string;
  attention: boolean;
  rows: { name: string; state: string; facts: string; attention: boolean; working: boolean }[];
  total: string;
}

/** Dev posts to the same channel when it is tested, so its figures must not be read as the live ones. */
const defaultTitle = () => (process.env.APP_ENV === 'dev' ? 'TEST SITE, not live · Influnet services' : 'Influnet services');

/** What both the card and the email say, in the same order. */
export function summarise(rows: Row[], now: Date, title = defaultTitle()): Summary {
  return {
    title,
    dateLabel: now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }),
    overall: overall(rows),
    attention: rows.some(needsAttention),
    rows: rows.map((r) => ({ name: r.name, state: STATE[r.state], facts: facts(r), attention: needsAttention(r), working: r.state === 'working' })),
    total: monthTotal(rows),
  };
}

export function summaryCard(rows: Row[], now: Date, title?: string): object {
  const s = summarise(rows, now, title);
  const text = (value: string, more: object = {}) => ({ type: 'TextBlock', text: value, wrap: true, ...more });
  return {
    type: 'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.4',
    msteams: { width: 'Full' },
    body: [
      text(`${s.title} · ${s.dateLabel}`, { weight: 'Bolder', size: 'Large' }),
      text(s.overall, { weight: 'Bolder', color: s.attention ? 'Attention' : 'Good' }),
      ...s.rows.map((r) => ({
        type: 'Container',
        separator: true,
        items: [
          text(`**${r.name}** · ${r.state}`, { color: r.attention ? 'Attention' : r.working ? 'Good' : 'Default' }),
          ...(r.facts ? [text(r.facts, { isSubtle: true, spacing: 'None', size: 'Small' })] : []),
        ],
      })),
      text(s.total, { separator: true, weight: 'Bolder' }),
    ],
  };
}
