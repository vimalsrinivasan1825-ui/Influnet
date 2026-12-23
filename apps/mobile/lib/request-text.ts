/**
 * A request stores its title and its brief in one column: the title is line
 * one, then a blank line, then the brief (POST /api/collabs). Older rows and
 * short notes have no title line, so a long or lone first line is all brief.
 */
export function splitRequest(message: string | null | undefined): { title: string | null; body: string } {
  const text = (message ?? '').trim();
  const cut = text.indexOf('\n');
  if (cut < 0) return text.length <= 60 ? { title: text || null, body: '' } : { title: null, body: text };
  const first = text.slice(0, cut).trim();
  const rest = text.slice(cut).trim();
  return first.length <= 80 ? { title: first, body: rest } : { title: null, body: text };
}
