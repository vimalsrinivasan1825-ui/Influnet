// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODULES } from '@/lib/admin-insights';
import { redactHidden } from '@/lib/admin-access';
import { toPdf, toXlsx } from '@/lib/report-files';

const report = {
  totals: { new_users: 4, spend_paise: 105050, cpr_paise: 26263, tamil_nadu: 1, kerala: 0, karnataka: 0, andhra_telangana: 1, others: 2 },
  rows: [{ day: '2026-12-21', new_users: 4, spend_paise: 105050, cpr_paise: 26263, tamil_nadu: 1, kerala: 0, karnataka: 0, andhra_telangana: 1, others: 2 }],
};

describe('report files', () => {
  it('puts the daily ads report in rupees, with a total', () => {
    const rows = MODULES.ad_daily.csv!(report);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ Date: '2026-12-21', 'Amount spent (INR)': 1050.5, 'CPR (INR)': 262.63, 'Andhra & Telangana': 1 });
    expect(rows[1].Date).toBe('Total');
  });

  it('keeps hidden money out although the export renames its columns', () => {
    const rows = MODULES.ad_daily.csv!(redactHidden(report, ['money']));
    expect(rows[0]['Amount spent (INR)']).toBeNull();
    expect(rows[1]['CPR (INR)']).toBeNull();
    expect(rows[0]['New users']).toBe(4);
  });

  it('writes a workbook other programs can open', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'xlsx-')), 'r.xlsx');
    writeFileSync(path, toXlsx([{ 'A & B': '=1+1 <x>', n: 12.5, phone: 'secret' }], ['phone']));
    execFileSync('unzip', ['-tq', path]);
    const sheet = execFileSync('unzip', ['-p', path, 'xl/worksheets/sheet1.xml']).toString();
    expect(sheet).toContain('A &amp; B');
    expect(sheet).toContain('=1+1 &lt;x&gt;');
    expect(sheet).toContain('<v>12.5</v>');
    expect(sheet).not.toContain('secret');
  });

  it('writes a PDF', async () => {
    const pdf = await toPdf('Spent on ads', 'December', MODULES.ad_daily.csv!(report));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
