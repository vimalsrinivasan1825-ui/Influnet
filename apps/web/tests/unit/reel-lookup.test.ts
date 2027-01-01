import { afterEach, describe, expect, it, vi } from 'vitest';
import { instagramAnswers, lookAtReel, postTime, readAnswer } from '@/lib/reel-lookup';

afterEach(() => vi.unstubAllGlobals());
const answers = (f: (url: string) => Response | Promise<Response>) => vi.stubGlobal('fetch', vi.fn((u: string) => Promise.resolve(f(decodeURIComponent(u)))));

describe('what an answer about a reel means', () => {
  it('reads the account, the whole caption and the day it was posted', () => {
    expect(readAnswer(200, { media_id: '1949525278281554174_10013772027', author_name: 'maya', title: '#ad @influnet' }))
      .toEqual({ state: 'up', owner: 'maya', caption: '#ad @influnet', takenAt: expect.stringMatching(/^2019-01-04T/) });
  });
  it('is gone only when Instagram says so in its own words', () => {
    expect(readAnswer(404, { message: 'No Media Match', status: 'fail' })).toEqual({ state: 'gone' });
    for (const [status, body] of [[404, null], [404, { message: 'Not found' }], [200, { message: 'No Media Match' }], [200, null], [200, {}], [302, null], [401, { message: 'login_required' }], [429, null], [500, 'x']] as [number, unknown][])
      expect(readAnswer(status, body).state, `${status} ${JSON.stringify(body)}`).toBe('unknown');
  });
  it('does not guess a day from an odd number', () => {
    for (const id of [null, '', 'abc', '12', '99999999999999999999_1', 5]) expect(postTime(id)).toBeNull();
  });
});

describe('asking', () => {
  it('never says gone when there is no answer', async () => {
    answers(() => { throw new Error('down'); });
    expect((await lookAtReel('DAbc123xyz')).state).toBe('unknown');
    answers(() => new Response('<html>', { status: 200 }));
    expect((await lookAtReel('DAbc123xyz')).state).toBe('unknown');
    expect((await lookAtReel('../../x')).state).toBe('unknown');
  });
  it('knows that Instagram answers only when a post that exists is found', async () => {
    answers(() => Response.json({ message: 'No Media Match' }, { status: 404 }));
    expect(await instagramAnswers()).toBe(false);
    answers((u) => (u.includes('CmUv48DLvxd') ? Response.json({ media_id: '2996230273062861917_4' }) : new Response(null, { status: 404 })));
    expect(await instagramAnswers()).toBe(true);
  });
});
