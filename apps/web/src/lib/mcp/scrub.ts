import { redactHidden } from '@/lib/admin-access';

/** Field groups never sent to Claude, even for a super admin (lib/admin-access.ts). */
export const MCP_HIDDEN = ['email', 'phone', 'device'];

const SECRET_KEY = /(^|_)(token|secret|password|otp|api_key|signature|hash|ip)s?$/;
const IN_TEXT: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email hidden]'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[secret hidden]'],
  [/\b(?:sbp|sk|rzp|re|phx|phc|inf)_[A-Za-z0-9_-]{12,}/g, '[secret hidden]'],
  // Numbers written with +, then Indian mobiles however people space them.
  [/(?<!\w)\+\d(?:[\s-]?\d){8,13}(?!\w)/g, '[phone hidden]'],
  [/(?<![\w.-])(?:\+?91[\s-]?|0)?[6-9]\d(?:[\s-]?\d){8}(?![\w-])/g, '[phone hidden]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[address hidden]'],
  [/\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi, '[address hidden]'],
];

export function scrubText(s: string): string {
  let out = s;
  for (const [re, to] of IN_TEXT) out = out.replace(re, to);
  return out;
}

/**
 * Everything on its way to Claude passes here: private fields by name, then
 * emails, phone numbers and keys that people typed into ordinary text.
 */
export function scrub<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return scrubText(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, child]) =>
        [scrubText(k), SECRET_KEY.test(k.toLowerCase()) && child != null ? 'Hidden' : walk(child)]));
    }
    return v;
  };
  return walk(redactHidden(value, MCP_HIDDEN)) as T;
}

const MAX_CHARS = 60_000;

/** Shortens the longest lists until the answer fits, and says that it did. */
export function fit(value: unknown): string {
  let text = JSON.stringify(value);
  if (text.length <= MAX_CHARS) return text;
  const data = JSON.parse(text) as unknown;
  while (text.length > MAX_CHARS) {
    let longest: unknown[] = [];
    const look = (v: unknown) => {
      if (Array.isArray(v) && v.length > longest.length) longest = v;
      if (v && typeof v === 'object') Object.values(v).forEach(look);
    };
    look(data);
    if (longest.length < 2) return `${text.slice(0, MAX_CHARS)}\n[Cut: the answer was too long. Ask for less.]`;
    longest.length = Math.floor(longest.length / 2);
    text = JSON.stringify(data);
  }
  return `${text}\n[Shortened: long lists were cut to fit. Use a filter, a limit or an offset to see the rest.]`;
}
