import { describe, expect, it } from 'vitest';
import {
  EMPTY_CAMPAIGN, applicationMoment, brandCampaignMoment, campaignBody, campaignFormOf, campaignFormProblem, campaignPay, campaignState, type CampaignRow,
} from '@influnet/core';

const at = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
const full = { ...EMPTY_CAMPAIGN, title: 'Reels', deliverables: 'x'.repeat(50), platforms: ['instagram'] };

describe('campaign moment', () => {
  it('calls a live campaign past its last day ended', () => {
    expect(campaignState({ status: 'live', expires_at: at(-1) })).toBe('ended');
    expect(campaignState({ status: 'live', expires_at: at(1) })).toBe('live');
    expect(campaignState({ status: 'live', expires_at: null })).toBe('live');
  });
  it('gives the brand a way out of every state it can leave', () => {
    expect(brandCampaignMoment({ status: 'draft' }, 0).primary?.act).toBe('publish');
    expect(brandCampaignMoment({ status: 'closed' }, 0).primary?.act).toBe('reopen');
    expect(brandCampaignMoment({ status: 'live', expires_at: at(-1) }, 0).primary?.act).toBe('reopen');
    expect(brandCampaignMoment({ status: 'live', expires_at: at(5) }, 2)).toMatchObject({ turn: 'you', title: '2 creators applied' });
    expect(brandCampaignMoment({ status: 'live', expires_at: at(5) }, 0).turn).toBe('them');
  });
  it('sends an accepted creator to the chat', () => {
    expect(applicationMoment('accepted', 'Kavi').primary?.act).toBe('chat');
    expect(applicationMoment('applied', 'Kavi').turn).toBe('them');
  });
  it('never shows zero as the pay', () => {
    expect(campaignPay(0, 0)).toBeNull();
    expect(campaignPay(5000, null)).toBe('From ₹5,000');
    expect(campaignPay(5000, 5000)).toBe('₹5,000');
  });
});

describe('campaign form', () => {
  it('asks for more only when publishing', () => {
    expect(campaignFormProblem({ ...EMPTY_CAMPAIGN, title: 'Reels' }, false)).toBeNull();
    expect(campaignFormProblem({ ...EMPTY_CAMPAIGN, title: 'Reels' }, true)).toMatch(/little more/);
    expect(campaignFormProblem(full, true)).toBeNull();
    expect(campaignFormProblem({ ...full, budgetMin: '9', budgetMax: '5' }, false)).toMatch(/less than/);
    expect(campaignFormProblem({ ...full, lastDay: '2020-01-01' }, true)).toMatch(/has passed/);
  });
  it('clears a field on edit and leaves it out on create', () => {
    expect(campaignBody(full, true).budget_min).toBeNull();
    expect(campaignBody(full, false).budget_min).toBeUndefined();
  });
  it('keeps topics it does not draw, and the same last day', () => {
    const row: CampaignRow = { id: '1', title: 'a', status: 'live', platforms: [], categories: ['Finance'], budget_min: 1, budget_max: null, delivery_by: null, follower_min: null, location: null, expires_at: new Date('2027-01-08T23:59:59').toISOString() };
    const form = campaignFormOf(row);
    expect(form.lastDay).toBe('2027-01-08');
    expect(campaignBody(form, true)).toMatchObject({ categories: ['Finance'], expires_at: row.expires_at });
  });
});
