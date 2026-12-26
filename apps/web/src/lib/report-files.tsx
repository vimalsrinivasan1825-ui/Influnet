import { crc32, deflateRawSync } from 'node:zlib';
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';

/**
 * An admin report as an Excel workbook or a PDF table. Both take the same rows
 * as the CSV export (already masked for the person asking) and keep its rule
 * that columns named in `omit` stay out.
 */
export type ReportRow = Record<string, unknown>;

/** A PDF is laid out in memory, page by page. Longer lists belong in Excel. */
export const MAX_PDF_ROWS = 1000;

const columnsOf = (rows: ReportRow[], omit: string[]) => Object.keys(rows[0] ?? {}).filter((c) => !omit.includes(c));
const textOf = (v: unknown) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const xml = (s: string) =>
  // Control characters are not allowed in XML at all, and Excel refuses the file.
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A minimal ZIP: what an .xlsx file is. */
function zip(files: [name: string, body: string][]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of files) {
    const raw = Buffer.from(body, 'utf8');
    const data = deflateRawSync(raw);
    const path = Buffer.from(name, 'utf8');
    const meta = Buffer.alloc(26); // the fields both headers share
    meta.writeUInt16LE(20, 0);
    meta.writeUInt16LE(0x0800, 2);
    meta.writeUInt16LE(8, 4);
    meta.writeUInt16LE(0x21, 8);
    meta.writeUInt32LE(crc32(raw), 10);
    meta.writeUInt32LE(data.length, 14);
    meta.writeUInt32LE(raw.length, 18);
    meta.writeUInt16LE(path.length, 22);
    const end = Buffer.alloc(14);
    end.writeUInt32LE(offset, 10);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), meta, path, data);
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), meta, end, path);
    offset += 30 + path.length + data.length;
  }
  const index = Buffer.concat(directory);
  const tail = Buffer.alloc(18);
  tail.writeUInt16LE(files.length, 4);
  tail.writeUInt16LE(files.length, 6);
  tail.writeUInt32LE(index.length, 8);
  tail.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, index, Buffer.from('PK\x05\x06', 'latin1'), tail]);
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'http://schemas.openxmlformats.org';

export function toXlsx(rows: ReportRow[], omit: string[] = []): Buffer {
  const cols = columnsOf(rows, omit);
  // Text cells are inline strings, so nothing typed by a visitor runs as a formula.
  const cell = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v)
      ? `<c><v>${v}</v></c>`
      : `<c t="inlineStr"><is><t xml:space="preserve">${xml(textOf(v))}</t></is></c>`;
  const lines = [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((r) => `<row>${r.map(cell).join('')}</row>`);
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', `${HEAD}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><cols><col min="1" max="${Math.max(cols.length, 1)}" width="18" customWidth="1"/></cols><sheetData>${lines.join('')}</sheetData></worksheet>`],
  ]);
}

const p = StyleSheet.create({
  page: { padding: 28, fontSize: 8, fontFamily: 'Helvetica', color: '#18181b' },
  title: { fontSize: 14, fontFamily: 'Helvetica-Bold', marginBottom: 2 },
  sub: { color: '#71717a', marginBottom: 12 },
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#e4e4e7' },
  head: { backgroundColor: '#f4f4f5', fontFamily: 'Helvetica-Bold' },
  cell: { flex: 1, paddingVertical: 4, paddingHorizontal: 4 },
  foot: { position: 'absolute', bottom: 14, right: 28, color: '#a1a1aa', fontSize: 7 },
});

export function toPdf(title: string, subtitle: string, rows: ReportRow[], omit: string[] = []): Promise<Buffer> {
  const cols = columnsOf(rows, omit);
  return renderToBuffer(
    <Document title={title}>
      <Page size="A4" orientation="landscape" style={p.page}>
        <Text style={p.title}>{title}</Text>
        <Text style={p.sub}>{subtitle}</Text>
        <View style={[p.row, p.head]} fixed>
          {cols.map((c) => <Text key={c} style={p.cell}>{c}</Text>)}
        </View>
        {rows.map((r, i) => (
          <View key={i} style={p.row} wrap={false}>
            {cols.map((c) => <Text key={c} style={p.cell}>{textOf(r[c])}</Text>)}
          </View>
        ))}
        <Text style={p.foot} fixed render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </Page>
    </Document>,
  );
}
