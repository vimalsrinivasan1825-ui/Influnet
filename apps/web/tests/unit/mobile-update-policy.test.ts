import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isImportantUpdate, quietUpdates } from '../../../mobile/lib/update-policy';

const app = JSON.parse(readFileSync(join(__dirname, '../../../mobile/app.json'), 'utf8')).expo;
const eas = JSON.parse(readFileSync(join(__dirname, '../../../mobile/eas.json'), 'utf8')).build;
const update = (importantUpdateFrom?: unknown) => ({ extra: { expoClient: { extra: { importantUpdateFrom } } } });

describe('who an app update interrupts', () => {
  it('is quiet in the store build and nowhere else', () => {
    expect(quietUpdates(eas.production.channel)).toBe(true);
    for (const name of ['development', 'preview', 'preview-device']) expect(quietUpdates(eas[name].channel)).toBe(false);
    expect(quietUpdates(null)).toBe(false);
  });

  it('tells only phones older than an important update', () => {
    const m = update('2027-01-10T10:00:00Z');
    expect(isImportantUpdate(m, '2027-01-09T10:00:00Z')).toBe(true);
    // Already on it, or on something newer.
    expect(isImportantUpdate(m, '2027-01-10T10:00:00Z')).toBe(false);
    expect(isImportantUpdate(m, '2027-01-11T10:00:00Z')).toBe(false);
  });

  it('stays quiet when nothing, or nonsense, is set', () => {
    for (const m of [update(''), update(), update('soon'), update(true), {}, null, undefined]) {
      expect(isImportantUpdate(m, '2020-01-01T00:00:00Z')).toBe(false);
    }
  });

  it('is set in app.json to a real time or left empty', () => {
    const v = app.extra.importantUpdateFrom;
    expect(v === '' || Number.isFinite(Date.parse(v))).toBe(true);
  });
});
