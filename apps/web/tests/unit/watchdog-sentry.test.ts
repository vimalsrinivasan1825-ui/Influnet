import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bugCard, headline, isNoise, notWatching, runSentryWatch, statesOf, tell, whereOf, type Bug, type WatchState } from '../../src/lib/watchdog/sentry-watch';

const HOUR = 60 * 60_000;
const NOW = Date.parse('2027-01-01T12:00:00Z');
const quiet = () => Array<number>(24).fill(0);

const bug = (id: string, substatus = 'new', over: Partial<Bug> = {}): Bug => ({
  id, shortId: `X-${id}`, title: `Error ${id}`, culprit: 'POST /api/thing', level: 'error',
  count: 3, userCount: 2, firstSeen: '2027-01-01T11:00:00Z', lastSeen: '2027-01-01T11:59:00Z',
  permalink: `https://acme.sentry.io/issues/${id}/`, isNew: true, substatus, hourly: quiet(),
  file: '', fn: '', ...over,
});

let posted: string[] = [];
let teamsUp = true;

beforeEach(() => {
  posted = [];
  teamsUp = true;
  vi.stubEnv('APP_ENV', 'staging');
  vi.stubEnv('SENTRY_API_TOKEN', 'secret-token');
  vi.stubEnv('SENTRY_ORG', 'acme');
  vi.stubEnv('SENTRY_PROJECT', 'web');
  vi.stubEnv('TEAMS_ALERTS_WEBHOOK_URL', 'https://example.invalid/hook');
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    posted.push(JSON.parse(String(init.body)).attachments[0].content.body[0].text);
    return new Response(null, { status: teamsUp ? 202 : 500 });
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const round = (state: WatchState, bugs: Bug[], at = NOW, complete = true) => tell(state, { bugs, complete }, at, 'acme');
const watching: WatchState = { told: {} };

describe('what is told', () => {
  it('says nothing about what was open when watching began', async () => {
    const state = await round({}, [bug('1'), bug('2', 'regressed')]);
    expect(posted).toEqual([]);
    await round(state, [bug('1'), bug('2', 'regressed')], NOW + HOUR);
    expect(posted).toEqual([]);
  });

  it('tells a new bug once, however long it stays new', async () => {
    let state = await round(watching, [bug('1')]);
    state = await round(state, [bug('1', 'ongoing')], NOW + 48 * HOUR);
    await round(state, [bug('1')], NOW + 96 * HOUR);
    expect(posted).toEqual(['New bug in the live app']);
  });

  it('tells a fixed bug that came back, again only after it was fixed again', async () => {
    let state = await round({ told: { '1': { new: NOW - 100 * HOUR } } }, [bug('1', 'regressed')]);
    state = await round(state, [bug('1', 'regressed')], NOW + 2 * HOUR);
    state = await round(state, [], NOW + 4 * HOUR);
    await round(state, [bug('1', 'regressed')], NOW + 5 * HOUR);
    expect(posted).toEqual(['A fixed bug is back', 'A fixed bug is back']);
  });

  it('does not forget a bug that only fell off a cut-off list', async () => {
    let state = await round(watching, [bug('1', 'regressed')]);
    state = await round(state, [], NOW + 4 * HOUR, false);
    await round(state, [bug('1', 'regressed')], NOW + 5 * HOUR);
    expect(posted).toHaveLength(1);
  });

  it('sends one card for a new bug that is also spiking, then says nothing for the spike', async () => {
    const hot = bug('1', 'new', { hourly: [...quiet().slice(2), 30, 40] });
    const state = await round(watching, [hot]);
    await round(state, [hot], NOW + HOUR);
    expect(posted).toEqual(['New bug in the live app']);
  });

  it('counts a spike only when the hour is far above usual', () => {
    const at = (usual: number, last: number) => statesOf(bug('1', 'ongoing', { hourly: [...Array(22).fill(usual), 0, last] }));
    expect(at(0, 20)).toEqual(['spike']);
    expect(at(0, 19)).toEqual([]);
    expect(at(10, 40)).toEqual([]);
    expect(statesOf(bug('1', 'escalating', { hourly: [...quiet().slice(1), 1] }))).toEqual(['spike']);
    expect(statesOf(bug('1', 'escalating'))).toEqual([]);
  });

  it('sends five cards an hour, then one that counts the rest', async () => {
    const many = Array.from({ length: 9 }, (_, i) => bug(String(i)));
    const state = await round(watching, many);
    expect(posted).toHaveLength(6);
    expect(posted[5]).toBe('And 4 more new or returning bugs in the live app');
    await round(state, many, NOW + 10 * 60_000);
    expect(posted).toHaveLength(6);
  });

  it('keeps a later bug waiting when both the cards and the summary are used up', async () => {
    const many = Array.from({ length: 7 }, (_, i) => bug(String(i)));
    let state = await round(watching, many);
    state = await round(state, [...many, bug('late')], NOW + 20 * 60_000);
    expect(posted).toHaveLength(6);
    await round(state, [...many, bug('late')], NOW + HOUR + 60_000);
    expect(posted).toHaveLength(7);
  });

  it('tries again when Teams did not take the card', async () => {
    teamsUp = false;
    const state = await round(watching, [bug('1')]);
    teamsUp = true;
    await round(state, [bug('1')], NOW + 10 * 60_000);
    expect(posted).toHaveLength(2);
  });
});

describe('what a card carries', () => {
  it('shows a message only when software wrote all of it', () => {
    for (const title of [
      'Error: Payment failed for Ravi Kumar',
      'Error: ravikumar is already taken',
      'Error: [object Event]',
      'TypeError: meena.s is not iterable',
      'Something odd happened to Meena',
    ]) {
      const shown = headline(title);
      expect(shown.hidden).toBe(true);
      expect(shown.text).toMatch(/^(Type)?Error$/);
    }
    expect(headline('Error: Payment webhook: no ledger row for order').text).toBe('Payment webhook: no ledger row for order');
    expect(headline('CircuitOpenError: apify is temporarily unavailable (circuit open)').hidden).toBe(false);
    expect(headline('Error: PGRST204: Could not find the column of Ravi').text).toBe('Database error PGRST204');
    expect(headline('Error: API 500 on /api/creators/ravikumar: Not found').text).toBe('API 500 on /api/creators/…');
    expect(headline("TypeError: Cannot read properties of undefined (reading 'ravikumar')").text)
      .toBe('TypeError: Cannot read properties of undefined');
  });

  it('says where without giving away whose page it was', () => {
    const at = (file: string, culprit: string | null = null) => whereOf({ file, culprit });
    expect(at('/app/.next/server/chunks/apps_web_src_lib_circuit-breaker_ts_1uz._.js')).toBe('lib/circuit-breaker.ts');
    expect(at('apps/web/src/components/dashboard/upgrade-card.tsx')).toBe('components/dashboard/upgrade-card.tsx');
    const catcher = 'apps/web/src/components/observability-provider.tsx';
    expect(at(catcher, 'https://x.io/ravikumar')).toBe('a public profile page');
    expect(at(catcher, 'https://x.io/b/ravikumar')).toBe('page /b');
    expect(at(catcher, 'https://x.io/pay/secret-token')).toBe('page /pay');
    expect(at('', 'https://x.io/dashboard/billing?x=1')).toBe('page /dashboard/billing');
    expect(at('/app/.next/server/chunks/_1o6n._.js', 'p(/app/chunks/_1o6n._.js)')).toBe('not recorded');
  });

  it('never cards the errors of an in-app browser', () => {
    expect(isNoise({ title: 'Error: Error invoking postMessage: Java object is gone', file: '' })).toBe(true);
    expect(isNoise({ title: 'Error: anything', file: 'iabjs://navigation_performance_logger_android' })).toBe(true);
    expect(isNoise({ title: 'Error: Script error.', file: '' })).toBe(true);
    expect(isNoise({ title: 'Error: Script error in checkout', file: '' })).toBe(false);
  });

  it('links to Sentry and nowhere else', () => {
    const actions = (b: Bug) => (bugCard('new', b) as { actions: unknown[] }).actions;
    expect(actions(bug('1'))).toHaveLength(1);
    expect(actions(bug('1', 'new', { permalink: 'https://evil.example/sentry.io/' }))).toEqual([]);
  });
});

describe('the ten-minute run', () => {
  function database() {
    const saved: WatchState[] = [];
    const sb = {
      from: () => ({ update: (v: { sentry_watch: WatchState }) => ({ eq: async () => (saved.push(v.sentry_watch), { error: null }) }) }),
    };
    return { sb: sb as never, saved };
  }
  const sentry = (status: number, rows: object[] = []) => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      asked.push(url);
      return new Response(JSON.stringify(rows), { status });
    }));
    return asked;
  };

  it('is off anywhere but live, and says what is missing there', () => {
    vi.stubEnv('APP_ENV', 'dev');
    expect(notWatching()).toBe('not the live app');
    vi.stubEnv('APP_ENV', 'staging');
    vi.stubEnv('SENTRY_API_TOKEN', '');
    expect(notWatching()).toBe('SENTRY_API_TOKEN not set');
  });

  it('asks Sentry for the live environments only, and not again for ten minutes', async () => {
    const asked = sentry(200);
    const { sb, saved } = database();
    await runSentryWatch(sb, {}, NOW);
    expect(asked.map((u) => new URL(u).searchParams.get('environment'))).toEqual(['staging', 'production']);
    await runSentryWatch(sb, saved[saved.length - 1], NOW + 5 * 60_000);
    expect(asked).toHaveLength(2);
    await runSentryWatch(sb, saved[saved.length - 1], NOW + 10 * 60_000);
    expect(asked).toHaveLength(4);
  });

  it('counts failed reads and keeps what was told', async () => {
    sentry(401);
    const { sb, saved } = database();
    await runSentryWatch(sb, { told: { '1': { new: 1 } }, failures: 5 }, NOW);
    expect(saved[saved.length - 1]).toMatchObject({ failures: 6, told: { '1': { new: 1 } } });
  });

  it('treats both environments unknown as a failed read, not as no bugs', async () => {
    sentry(404);
    const { sb, saved } = database();
    await runSentryWatch(sb, {}, NOW);
    expect(saved[saved.length - 1].failures).toBe(1);
  });
});
