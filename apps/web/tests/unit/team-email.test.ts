import { describe, expect, it } from 'vitest';
import { inboxOf, isTeamEmail, loginsFor, teamEmail } from '@/lib/team-email';

describe('team logins', () => {
  it('tags an address once, and gives the inbox back', () => {
    expect(teamEmail(' Sam@X.com ')).toBe('sam+influnet-team@x.com');
    expect(teamEmail('sam+influnet-team@x.com')).toBe('sam+influnet-team@x.com');
    expect(inboxOf(teamEmail('sam+work@x.com'))).toBe('sam+work@x.com');
  });

  it('leaves everyone else alone', () => {
    expect(inboxOf('Sam@X.com')).toBe('Sam@X.com');
    expect(isTeamEmail('sam@influnet-team.com')).toBe(false);
    expect(isTeamEmail(null)).toBe(false);
  });

  it('tries the app first, and the console first for the team', () => {
    expect(loginsFor('a@b.com', false)).toEqual(['a@b.com', 'a+influnet-team@b.com']);
    expect(loginsFor('a@b.com', true)).toEqual(['a+influnet-team@b.com', 'a@b.com']);
    expect(loginsFor('a+influnet-team@b.com', false)).toEqual(['a+influnet-team@b.com']);
  });
});
