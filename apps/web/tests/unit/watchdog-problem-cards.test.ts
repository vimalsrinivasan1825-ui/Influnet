import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const teams = vi.hoisted(() => ({ cards: [] as string[], set: true, accepts: true }));
vi.mock('@/lib/teams', () => ({
  teamsChannelSet: () => teams.set,
  postTeamsCard: async (_channel: string, card: object) => {
    if (teams.accepts) teams.cards.push(JSON.stringify(card));
    return teams.accepts;
  },
}));

import type { Alert } from '@/lib/watchdog/alert';
import { tellProblems } from '@/lib/watchdog/problem-cards';

const MIN = 60_000;
const T = Date.parse('2027-01-11T00:00:00Z');
const login: Alert = { name: 'login_down', severity: 'critical', text: 'Nobody can log in.' };
const filling: Alert = { name: 'database_filling', severity: 'warning', text: 'Over 80% full.' };
const full: Alert = { name: 'database_full', severity: 'critical', text: 'Almost full.' };

describe('problem cards', () => {
  beforeEach(() => { teams.cards.length = 0; teams.set = true; teams.accepts = true; });
  afterEach(() => vi.unstubAllEnvs());

  it('says a problem once, with what to do, and once when it is over', async () => {
    let told = await tellProblems({}, [login], true, T);
    expect(teams.cards).toHaveLength(1);
    expect(teams.cards[0]).toContain('URGENT');
    expect(teams.cards[0]).toContain('Nobody can log in.');
    expect(teams.cards[0]).toContain('What to do first');
    for (let i = 1; i <= 30; i++) told = await tellProblems(told, [login], true, T + i * MIN);
    told = await tellProblems(told, [], true, T + 35 * MIN);
    expect(teams.cards).toHaveLength(1);
    told = await tellProblems(told, [], true, T + 40 * MIN);
    expect(teams.cards).toHaveLength(2);
    expect(teams.cards[1]).toContain('Solved, after about 30 min');
    expect(told).toEqual({});
  });

  it('is one problem when it flickers', async () => {
    let told = await tellProblems({}, [login], true, T);
    told = await tellProblems(told, [], true, T + 5 * MIN);
    await tellProblems(told, [login], true, T + 6 * MIN);
    expect(teams.cards).toHaveLength(1);
  });

  it('never says solved when a check could not be read', async () => {
    const told = await tellProblems({}, [login], true, T);
    expect(await tellProblems(told, [], false, T + 60 * MIN)).toHaveProperty('login_down');
    expect(teams.cards).toHaveLength(1);
  });

  it('does not call a problem solved when it got worse', async () => {
    let told = await tellProblems({}, [filling], true, T);
    told = await tellProblems(told, [full], true, T + 60 * MIN);
    expect(teams.cards).toHaveLength(2);
    expect(teams.cards.join()).not.toContain('Solved');
    expect(Object.keys(told)).toEqual(['database_full']);
  });

  it('tries again when Teams did not accept the card', async () => {
    teams.accepts = false;
    const told = await tellProblems({}, [login], true, T);
    expect(told).toEqual({});
    teams.accepts = true;
    await tellProblems(told, [login], true, T + MIN);
    expect(teams.cards).toHaveLength(1);
  });

  it('marks the test site', async () => {
    vi.stubEnv('APP_ENV', 'dev');
    await tellProblems({}, [login], true, T);
    expect(teams.cards[0]).toContain('TEST SITE, not live');
  });

  it('does nothing without a channel', async () => {
    teams.set = false;
    expect(await tellProblems({}, [login], true, T)).toEqual({});
  });
});
