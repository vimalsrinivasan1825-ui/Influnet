import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../mobile/lib/api', () => ({ endpoints: {} }));
vi.mock('../../../mobile/lib/file-part', () => ({ appendFile: async () => {} }));

import { proofProblem } from '../../../mobile/lib/upload';

const root = join(__dirname, '../../../..');

describe('payment screenshot upload', () => {
  it('says why storage refused it (always HTTP 400, reason in the body)', () => {
    expect(proofProblem(400, '{"statusCode":"415","error":"invalid_mime_type","message":"mime type image/heic is not supported"}')).toMatch(/JPG or PNG/);
    expect(proofProblem(400, '{"statusCode":"413","error":"Payload too large"}')).toMatch(/too large/);
    expect(proofProblem(500, '')).toMatch(/try again/);
  });

  it('takes HEIC, which is what some iPhones save screenshots as', () => {
    expect(readFileSync(join(root, 'supabase/migrations/240_heic_payment_screenshots.sql'), 'utf8')).toMatch(/image\/heic/);
    expect(readFileSync(join(root, 'apps/mobile/components/project-job.tsx'), 'utf8')).toMatch(/PreferredAssetRepresentationMode\.Compatible/);
  });
});
