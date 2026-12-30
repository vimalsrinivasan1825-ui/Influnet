import { afterEach, describe, expect, it, vi } from 'vitest';
import { postTeamsCard } from '../../src/lib/teams';

const SECRET = 'https://example.invalid/workflows/secret-token';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('postTeamsCard', () => {
  it('does nothing when the channel has no address', async () => {
    vi.stubEnv('TEAMS_ALERTS_WEBHOOK_URL', '');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await postTeamsCard('alerts', {})).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('wraps the card the way the webhook expects, per channel', async () => {
    vi.stubEnv('TEAMS_DAILY_WEBHOOK_URL', SECRET);
    const fetch = vi.fn(async () => new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetch);
    expect(await postTeamsCard('daily', { type: 'AdaptiveCard' })).toBe(true);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(SECRET);
    expect(JSON.parse(String(init.body))).toEqual({
      type: 'message',
      attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { type: 'AdaptiveCard' } }],
    });
  });

  it('never throws and never writes the address', async () => {
    vi.stubEnv('TEAMS_ALERTS_WEBHOOK_URL', SECRET);
    const written: string[] = [];
    for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...line: unknown[]) => void written.push(String(line[0])));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error(`could not reach ${SECRET}`); }));
    expect(await postTeamsCard('alerts', {})).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(SECRET, { status: 400 })));
    expect(await postTeamsCard('alerts', {})).toBe(false);
    expect(written.join('\n')).not.toContain('secret-token');
    expect(written).toHaveLength(2);
  });
});
