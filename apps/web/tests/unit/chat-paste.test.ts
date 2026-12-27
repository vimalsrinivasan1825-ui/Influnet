import { describe, expect, it } from 'vitest';
import { pastedFiles } from '@/lib/pasted-files';

describe('what a paste is', () => {
  const png = { name: 'a.png' };
  const paste = (files: object[], data: Record<string, string>) => pastedFiles({ files, getData: (k: string) => data[k] ?? '' } as unknown as DataTransfer);
  it('takes a screenshot, a copied web image and a file copied in Finder', () => {
    expect(paste([png], {})).toHaveLength(1);
    expect(paste([png], { 'text/html': '<img>' })).toHaveLength(1);
    expect(paste([png], { 'text/plain': 'a.png' })).toHaveLength(1);
  });
  it('leaves spreadsheet cells and plain text as text', () => {
    expect(paste([png], { 'text/html': '<table>', 'text/plain': '1 2' })).toHaveLength(0);
    expect(paste([], { 'text/plain': 'hi' })).toHaveLength(0);
  });
});
