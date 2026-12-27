import { describe, expect, it } from 'vitest';
import { liveClaim, outsidePaymentWay, paymentDue, type OutsidePaymentClaim } from '@influnet/core';

const claim = (over: Partial<OutsidePaymentClaim>) => ({ stage_key: 'advance_payment', status: 'pending', ...over }) as OutsidePaymentClaim;

describe('paymentDue', () => {
  it('splits the budget by the agreed advance', () => {
    const terms = { budget: '5000', advance_amount: '1500.50' };
    expect(paymentDue('advance_payment', terms)).toBe(1500.5);
    expect(paymentDue('final_payment', terms)).toBe(3499.5);
  });
  it('asks for everything up front when no advance was agreed', () => {
    expect(paymentDue('advance_payment', { budget: 5000, advance_amount: null })).toBe(5000);
    expect(paymentDue('final_payment', { budget: 5000, advance_amount: null })).toBeNull();
  });
  it('has nothing to ask for without a budget', () => {
    expect(paymentDue('quick_payment', { budget: null })).toBeNull();
    expect(paymentDue('quick_payment', { budget: 0 })).toBeNull();
  });
});

describe('liveClaim', () => {
  it('reads only the latest claim of that stage', () => {
    const claims = [claim({ status: 'rejected' }), claim({ stage_key: 'final_payment' }), claim({ status: 'confirmed' })];
    expect(liveClaim(claims, 'advance_payment')?.status).toBe('rejected');
  });
  it('is nothing once taken back or paid by Razorpay', () => {
    expect(liveClaim([claim({ status: 'withdrawn' }), claim({ status: 'rejected' })], 'advance_payment')).toBeNull();
    expect(liveClaim([claim({ status: 'superseded' })], 'advance_payment')).toBeNull();
    expect(liveClaim(undefined, 'advance_payment')).toBeNull();
  });
});

it('reads as a sentence', () => {
  expect(['upi', 'bank_transfer', 'cash', 'other'].map(outsidePaymentWay)).toEqual(['by UPI', 'by bank transfer', 'in cash', 'another way']);
});
