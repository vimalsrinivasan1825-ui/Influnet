/** Finding the links in a message, so they can be tapped. */
import { find } from 'linkifyjs';

export interface TextPart {
  text: string;
  /** Set on a part that opens something: https:, http: or mailto: only. */
  href?: string;
}

const OPENABLE = /^(https?:\/\/|mailto:)/i;

/** The message cut into plain text and links, in order. "www.a.in" becomes https. */
export function textParts(body: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const link of find(body, { defaultProtocol: 'https' })) {
    if (!OPENABLE.test(link.href)) continue;
    if (link.start > at) parts.push({ text: body.slice(at, link.start) });
    parts.push({ text: body.slice(link.start, link.end), href: link.href });
    at = link.end;
  }
  if (at < body.length) parts.push({ text: body.slice(at) });
  return parts;
}

export const firstLink = (body: string): string | null => textParts(body).find((p) => p.href)?.href ?? null;
