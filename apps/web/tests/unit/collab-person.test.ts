import { describe, expect, it } from 'vitest';
import { speaks, whatsappNumber } from '@/components/dashboard/admin/collab-person';

describe('whatsappNumber', () => {
  it('gives wa.me a number with its country code', () => {
    for (const p of ['+91 98765 43210', '9876543210', '09876543210', '919876543210']) expect(whatsappNumber(p)).toBe('919876543210');
    expect(whatsappNumber('+971501234567')).toBe('971501234567');
  });
  it('gives nothing for a hidden, missing or odd number, so no button shows', () => {
    for (const p of [null, undefined, '', '12345', 'Hidden', '••••••••••', '98765abc43']) expect(whatsappNumber(p), String(p)).toBeNull();
  });
});

describe('speaks', () => {
  it('prefers what the team found out over what the profile says', () => {
    expect(speaks({ language: 'Tamil', languages: ['English'] })).toEqual(['Tamil']);
    expect(speaks({ language: null, languages: ['English', 'Hindi'] })).toEqual(['English', 'Hindi']);
    expect(speaks({ languages: null })).toEqual([]);
  });
});
