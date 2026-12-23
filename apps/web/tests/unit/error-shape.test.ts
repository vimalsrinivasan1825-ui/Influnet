import { describe, it, expect, afterEach, vi } from 'vitest';
import { describeError, isLocalDevelopment } from '@/lib/error-shape';

describe('describeError', () => {
  it('passes a real Error through untouched', () => {
    const e = new Error('boom');
    expect(describeError(e).error).toBe(e);
  });

  it('reads a Supabase/PostgREST error object instead of "[object Object]"', () => {
    const { error, fields } = describeError({
      message: 'permission denied for table creator_social_counts',
      code: '42501',
      details: null,
      hint: 'grant it',
    });
    expect(error.message).toBe('42501: permission denied for table creator_social_counts');
    expect(error.message).not.toContain('[object Object]');
    expect(fields).toEqual({ message: 'permission denied for table creator_social_counts', code: '42501', hint: 'grant it' });
  });

  it('falls back to JSON for an object with no message', () => {
    expect(describeError({ status: 500, reason: 'x' }).error.message).toBe('{"status":500,"reason":"x"}');
  });

  it('handles strings, null and circular objects without throwing', () => {
    expect(describeError('plain').error.message).toBe('plain');
    expect(describeError(null).error.message).toBe('Unknown error');
    const c: any = {}; c.self = c;
    expect(describeError(c).error.message).toBe('[unserialisable object]');
  });

  it('clips very long messages', () => {
    expect(describeError({ message: 'a'.repeat(2000) }).error.message.length).toBeLessThanOrEqual(501);
  });
});

describe('isLocalDevelopment', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is true under next dev, false when deployed or testing', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(isLocalDevelopment(undefined)).toBe(true);
    vi.stubEnv('NODE_ENV', 'production');
    expect(isLocalDevelopment(undefined)).toBe(false);
    vi.stubEnv('NODE_ENV', 'test');
    expect(isLocalDevelopment(undefined)).toBe(false);
  });

  it('can be overridden to test Sentry locally', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(isLocalDevelopment('true')).toBe(false);
  });
});
