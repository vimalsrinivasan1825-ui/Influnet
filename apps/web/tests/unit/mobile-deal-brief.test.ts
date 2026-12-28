import { describe, expect, it } from 'vitest';

import { pickBrief, type BriefCampaign, type BriefRequest } from '../../../mobile/lib/deal-brief';

const TODAY = '2026-12-28';
const req = (over: Partial<BriefRequest> = {}): BriefRequest => ({
  id: 'r1', status: 'accepted', message: 'Diwali reel\n\nTwo reels at home.', budget: 25000, created_at: '2026-12-20T10:00:00Z', ...over,
});
const camp = (over: Partial<BriefCampaign> = {}): BriefCampaign => ({
  id: 'c1', title: 'Rose serum launch', description: 'Show the serum.', deliverables: '1 reel', delivery_by: '2027-01-20',
  budget_min: 8000, budget_max: 15000, rate: 9000, acceptedAt: '2026-12-21T10:00:00Z', ...over,
});

describe('the first draft of the terms', () => {
  it('comes from the request: its title, brief and budget', () => {
    expect(pickBrief([req()], [], null, TODAY)).toMatchObject({ from: 'request', title: 'Diwali reel', description: 'Two reels at home.', budget: 25000 });
  });

  it('comes from the campaign when the request only carries its title', () => {
    const brief = pickBrief([req({ message: 'Rose serum launch', budget: 9000 })], [camp()], null, TODAY);
    expect(brief).toMatchObject({ from: 'campaign', description: 'Show the serum.', deliverables: '1 reel', budget: 9000, dueDate: '2027-01-20' });
  });

  it('prefers a campaign accepted after an older request between the same two', () => {
    expect(pickBrief([req()], [camp()], null, TODAY)?.title).toBe('Rose serum launch');
    expect(pickBrief([req({ created_at: '2026-12-25T10:00:00Z' })], [camp()], null, TODAY)?.title).toBe('Diwali reel');
  });

  it('does not reuse a brief that already became a project', () => {
    expect(pickBrief([req()], [camp()], '2026-12-22T10:00:00Z', TODAY)).toBeNull();
  });

  it('leaves out a delivery date that has passed, and a price nobody named', () => {
    expect(pickBrief([], [camp({ delivery_by: '2026-12-01', rate: null })], null, TODAY)).toMatchObject({ dueDate: '', budget: null });
  });

  it('ignores a request nobody accepted, and titles one that has no title line', () => {
    expect(pickBrief([req({ status: 'pending' })], [], null, TODAY)).toBeNull();
    const long = 'We would love two reels about our new winter range. Shot at home, please, with your own voice over.';
    expect(pickBrief([req({ message: long })], [], null, TODAY)).toMatchObject({ title: 'We would love two reels about our new winter range', description: long });
  });
});
