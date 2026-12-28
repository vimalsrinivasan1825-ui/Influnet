/**
 * A chat must always lead back to the other person's page. Accepting a request
 * drops a brand into the chat, and for months the creator's page could not be
 * opened from there (client report, 2026-12-28).
 */
import { describe, expect, it } from 'vitest';
import { profileRoute, toConversationRows } from '../../../mobile/lib/conversations';
import { toConnectionRows } from '@/lib/connections';

const chat = (role: string, username: string | null) => ({
  id: 'c1', created_at: '2026-12-28T00:00:00Z', updated_at: '2026-12-28T00:00:00Z',
  participants: [
    { user_id: 'me', profile: { name: 'Me', role: 'x', username: 'me' } },
    { user_id: 'them', profile: { name: 'Them', role, username } },
  ],
});

describe('opening the other person from a chat', () => {
  it('sends a brand to the creator, and a creator to the brand', () => {
    const [creator] = toConversationRows([chat('influencer', 'asha')], [], 'me');
    expect(profileRoute(creator.role, creator.username)).toEqual({ pathname: '/creator/[username]', params: { username: 'asha' } });
    const [brand] = toConversationRows([chat('business_owner', 'acme')], [], 'me');
    expect(profileRoute(brand.role, brand.username)).toEqual({ pathname: '/business/[username]', params: { username: 'acme' } });
  });

  it('offers no link when there is no page', () => {
    expect(profileRoute('influencer', null)).toBeNull();
    expect(profileRoute('admin', 'root')).toBeNull();
  });

  it('gives the website the same username', () => {
    expect(toConnectionRows([chat('influencer', 'asha')], [], 'me')[0].username).toBe('asha');
  });
});

describe('a chat whose other person deleted their account', () => {
  const alone = { ...chat('influencer', 'asha'), participants: [{ user_id: 'me', profile: { name: 'Me', role: 'influencer', username: 'me' } }] };

  it('is never shown under your own name', () => {
    const [row] = toConversationRows([alone], [], 'me');
    expect(row).toMatchObject({ name: 'Deleted account', gone: true, otherUserId: null, role: null, username: null });
    expect(toConnectionRows([alone], [], 'me')).toEqual([]);
  });

  it('leaves an ordinary chat alone', () => {
    expect(toConversationRows([chat('influencer', 'asha')], [], 'me')[0]).toMatchObject({ name: 'Them', gone: false });
  });

  it('marks your own account with (You)', () => {
    const project = { type: 'project' as const, project_id: 1, title: 'Reel', conversation_id: 'c1', partner: { id: 'me', name: 'Me' }, created_at: '2026-12-28T00:00:00Z' };
    expect(toConversationRows([alone], [project], 'me')[0].name).toBe('Me (You)');
  });
});
