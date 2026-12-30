import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findHelp, HELP_PLACES, HELP_POPULAR, HELP_TYPED, HELP_QUESTIONS, HELP_TOPICS } from '@influnet/core';

const app = join(__dirname, '../../../mobile/app');
const answer = (text: string) => findHelp(text)?.answer?.key ?? null;

describe('Home search', () => {
  it.each([
    ['chnge my price', 'price'], ['insta wrong', 'change-instagram'], ['not verified', 'verify'],
    ['withdraw', 'paid'], ['how do I get paid', 'paid'], ['gst', 'gst'], ['change city', 'city'],
    ['not getting notifications', 'missing'], ['turn off sound', 'quiet'], ['brand not finding me', 'found'],
    ['someone is harassing me', 'block'], ['talk to someone', 'human'], ['youtub', 'youtube'],
    ['upload video', 'draft'], ['delete', 'delete'], ['niche', 'niche'],
  ])('"%s" is answered by "%s"', (text, key) => expect(answer(text)).toBe(key));

  it('answers every one of its own questions', () => {
    for (const q of HELP_QUESTIONS) {
      const r = findHelp(q.ask)!;
      expect([r.answer?.key, ...r.questions.map((x) => x.key)], q.ask).toContain(q.key);
    }
  });
  it('finds every place by its name', () => {
    for (const [key, p] of Object.entries(HELP_PLACES)) expect(findHelp(p.title)?.places, p.title).toContain(key);
  });
  it('says when it found nothing, and when nothing was asked', () => {
    expect(findHelp('pizza')).toEqual({ answer: null, questions: [], places: [] });
    expect(findHelp('constructor')?.places).toEqual([]);
    for (const empty of ['', '   ', 'how do I', '???']) expect(findHelp(empty)).toBeNull();
  });
  it('offers both when "sign out" could mean two things', () => {
    const r = findHelp('logout')!;
    expect([r.answer, ...r.questions].filter(Boolean).map((q) => q!.key)).toEqual(expect.arrayContaining(['signout', 'devices']));
  });
  it('only leads to screens that exist', () => {
    for (const p of Object.values(HELP_PLACES)) {
      const path = p.href.split('?')[0].slice(1);
      const files = [`${path}.tsx`, `${path}/index.tsx`, `(tabs)/${path}.tsx`, ...(path.startsWith('setup/') ? ['setup/[item].tsx'] : [])];
      expect(files.some((f) => existsSync(join(app, f))), p.href).toBe(true);
    }
  });
  it('types only questions it can answer in the search bar, short enough for a small phone', () => {
    expect(HELP_TYPED.length).toBeGreaterThan(3);
    for (const k of HELP_TYPED) {
      const q = HELP_QUESTIONS.find((x) => x.key === k)!;
      expect(q.ask.length, q.ask).toBeLessThanOrEqual(28);
      const r = findHelp(q.ask)!;
      expect([r.answer?.key, ...r.questions.map((x) => x.key)], q.ask).toContain(k);
    }
  });
  it('has no repeated keys, and every topic has questions', () => {
    const keys = HELP_QUESTIONS.map((q) => q.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const t of HELP_TOPICS) expect(HELP_QUESTIONS.some((q) => q.topic === t)).toBe(true);
    for (const k of HELP_POPULAR) expect(keys).toContain(k);
  });
});
