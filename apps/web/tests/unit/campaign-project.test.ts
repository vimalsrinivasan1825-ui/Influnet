import { describe, expect, it } from 'vitest';
import { applicationMoment, campaignProject, campaignWorkWord, creatorCampaignWork, type CampaignRow } from '@influnet/core';

const day = (n: number) => new Date(Date.UTC(2026, 11, n)).toISOString();
const camp = (id: string, title: string, status?: string, brand = 'kavi') => ({
  id, title, status: 'live', platforms: [], categories: [], budget_min: null, budget_max: null, delivery_by: null, follower_min: null, location: null,
  business_user: { id: brand, name: brand }, ...(status ? { my_application: { id: 'a' + id, status, proposed_rate: null, created_at: day(5) } } : {}),
}) as CampaignRow;
const proj = (id: number, title: string, on = 8, x = {}) => ({ id, title, status: 'active', owner_user_id: 'kavi', counterparty_user_id: 'me', created_at: day(on), ...x });

describe('the project a campaign became', () => {
  it('is found by name, whatever the case and spacing', () => {
    const [w] = creatorCampaignWork([camp('1', 'Pongal  Reels', 'accepted')], [], [proj(7, 'pongal reels ')], 'me');
    expect(w.project?.id).toBe(7);
    expect(campaignWorkWord(w)).toBe('Project started');
  });
  it('is found after a rename only when it cannot be anything else', () => {
    const one = [camp('1', 'Pongal', 'accepted')];
    expect(creatorCampaignWork(one, [], [proj(7, 'Saree shoot')], 'me')[0].project?.id).toBe(7);
    expect(creatorCampaignWork(one, [], [proj(7, 'Saree shoot'), proj(8, 'Other')], 'me')[0].project).toBeNull();
    expect(creatorCampaignWork([...one, camp('2', 'Diwali', 'accepted')], [], [proj(7, 'Saree shoot')], 'me').every((w) => !w.project)).toBe(true);
  });
  it('is never older work, cancelled work, or work with somebody else', () => {
    const c = [camp('1', 'Pongal', 'accepted')];
    for (const p of [proj(7, 'Pongal', 2), proj(7, 'Pongal', 8, { status: 'cancelled' }), proj(7, 'Pongal', 8, { owner_user_id: 'dermi' }), proj(7, 'Pongal', 8, { counterparty_user_id: 'ravi' })]) {
      expect(creatorCampaignWork(c, [], [p], 'me')[0].project).toBeNull();
    }
    expect(campaignProject({ title: 'Pongal', brandId: 'kavi' }, 'me', { status: 'declined' }, [proj(7, 'Pongal')])).toBeNull();
  });
});

describe('the Applied list', () => {
  it('keeps work begun without an application, and puts work under way first', () => {
    const list = creatorCampaignWork([camp('1', 'Waiting', 'applied')], [camp('2', 'Direct'), camp('3', 'Untouched'), camp('1', 'Waiting')], [proj(9, 'Direct')], 'me');
    expect(list.map((w) => [w.campaign.id, campaignWorkWord(w)])).toEqual([['2', 'Project started'], ['1', 'Applied']]);
  });
  it('is just the applications while the projects or the account are not known', () => {
    expect(creatorCampaignWork([camp('1', 'A', 'accepted')], [], [], undefined).map((w) => campaignWorkWord(w))).toEqual(['You got it']);
  });
});

it('sends a creator to the project once there is one', () => {
  expect(applicationMoment('accepted', 'Kavi', { status: 'active' }).primary).toEqual({ label: 'Go to project', act: 'project' });
  expect(applicationMoment('accepted', 'Kavi', { status: 'completed' }).title).toBe('You finished this one');
});
