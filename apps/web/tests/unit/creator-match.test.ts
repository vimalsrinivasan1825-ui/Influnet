import { describe, expect, it } from 'vitest';
import { INDUSTRIES, NICHES, PAY_RANGES, payLabel, topicsForBrand, whySuggested } from '@influnet/core';

describe('which creators fit a business', () => {
  it('knows topics for every industry but Other', () => {
    for (const i of INDUSTRIES) {
      const { main, near } = topicsForBrand(i);
      expect(main.length > 0, i).toBe(i !== 'Other');
      for (const n of [...main, ...near]) expect(NICHES as readonly string[], `${i}: ${n}`).toContain(n);
      expect(new Set([...main, ...near]).size, i).toBe(main.length + near.length);
    }
  });
  it('puts what they chose themselves first, and ignores what is no topic', () => {
    expect(topicsForBrand('Food & Beverage', ['Travel', 'Nonsense'])).toEqual({ main: ['Travel'], near: ['Food & Cooking', 'Lifestyle', 'Entertainment'] });
    expect(topicsForBrand('Food & Beverage', [])).toEqual(topicsForBrand('Food & Beverage'));
    expect(topicsForBrand(null)).toEqual({ main: [], near: [] });
  });
  it('the pay steps leave no gap', () => {
    PAY_RANGES.forEach((r, i) => i && expect(r.min).toBe(PAY_RANGES[i - 1].max));
    expect(PAY_RANGES.map(payLabel)).toEqual(['Up to ₹1,000', '₹1,000 – ₹3,000', '₹3,000 – ₹5,000', '₹5,000 – ₹10,000', '₹10,000 or more']);
  });
  it('says why, the price first', () => {
    expect(whySuggested({ topic: 'Travel', same_place: true, over: true })).toBe('Open to your price');
    expect(whySuggested({ topic: 'Travel', same_place: true, over: false })).toBe('From your state');
    expect(whySuggested({ topic: null, same_place: false, over: false })).toBe('In your budget');
  });
});
