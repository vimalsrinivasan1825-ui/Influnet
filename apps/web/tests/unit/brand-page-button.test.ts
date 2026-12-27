import { describe, expect, it } from 'vitest';
import { campaignForButton, type BrandCampaign } from '@/lib/brand-campaigns';

const c = (id: string, myStatus: BrandCampaign['myStatus'] = null): BrandCampaign => ({ id, title: id, expiresAt: null, myStatus });

describe('the campaign behind the brand page button', () => {
  it('a stranger is offered the campaign they came from, else the first open one', () => {
    expect(campaignForButton([c('a'), c('b')], 'b', false)?.id).toBe('b');
    expect(campaignForButton([c('a', 'applied'), c('b')], undefined, false)?.id).toBe('b');
    expect(campaignForButton([], undefined, false)).toBeNull();
  });
  it('never swaps the campaign they came from for another one', () => {
    expect(campaignForButton([c('a'), c('b', 'shortlisted')], 'b', false)?.id).toBe('b');
  });
  it('someone already connected sees it only when they came from a campaign still open to them', () => {
    expect(campaignForButton([c('a')], undefined, true)).toBeNull();
    expect(campaignForButton([c('a')], 'a', true)?.id).toBe('a');
    expect(campaignForButton([c('a', 'applied')], 'a', true)?.id).toBe('a');
    expect(campaignForButton([c('a', 'accepted')], 'a', true)).toBeNull();
    expect(campaignForButton([c('a', 'declined')], 'a', true)).toBeNull();
  });
});
