/**
 * Receipt / proforma PDF template using @react-pdf/renderer.
 *
 * Renders from a frozen snapshot — never re-reads live data. The snapshot
 * is captured at issue time and stored in project_documents.snapshot.
 */
import { Document, Font, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import { REGULAR, SEMIBOLD } from './fonts';

// Helvetica, the built-in font, has no rupee sign.
Font.register({ family: 'Jakarta', fonts: [{ src: REGULAR, fontWeight: 400 }, { src: SEMIBOLD, fontWeight: 600 }] });
Font.registerHyphenationCallback((word) => [word]);

const INK = '#111114';
const SOFT = '#5c5c66';
const PINK = '#d90b7c';
const LINE = '#e6e6ea';

const styles = StyleSheet.create({
  page: { backgroundColor: '#ffffff', paddingHorizontal: 44, paddingTop: 40, paddingBottom: 72, fontSize: 10, lineHeight: 1.45, fontFamily: 'Jakarta', color: INK },
  strong: { fontWeight: 600 },
  soft: { color: SOFT },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { fontSize: 15, fontWeight: 600, color: PINK, letterSpacing: -0.4 },
  pill: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3, fontSize: 9, fontWeight: 600 },
  title: { fontSize: 30, fontWeight: 600, letterSpacing: -1, lineHeight: 1.15, marginTop: 34 },
  facts: { flexDirection: 'row', marginTop: 14 },
  fact: { marginRight: 34 },
  parties: { flexDirection: 'row', marginTop: 26 },
  party: { flex: 1, borderRadius: 12, backgroundColor: '#f6f6f8', padding: 14 },
  name: { fontSize: 12, fontWeight: 600, marginTop: 2, marginBottom: 2 },
  work: { marginTop: 26 },
  head: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: INK, paddingBottom: 6, marginTop: 22, color: SOFT, fontSize: 9 },
  row: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: LINE, paddingVertical: 10 },
  amount: { fontWeight: 600, textAlign: 'right' },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18, borderRadius: 14, backgroundColor: PINK, color: '#ffffff', paddingHorizontal: 18, paddingVertical: 13 },
  note: { marginTop: 16, fontSize: 8.5, color: SOFT },
  footer: { position: 'absolute', bottom: 32, left: 44, right: 44, borderTopWidth: 1, borderTopColor: LINE, paddingTop: 8, flexDirection: 'row', justifyContent: 'space-between', fontSize: 8, color: SOFT },
});

/**
 * B4 — tax invoices. The supplier is the CREATOR, not Influnet: nothing in
 * this codebase's payment flow deducts a platform fee (the Razorpay order
 * amount is always the full agreed budget), so Influnet is never a financial
 * party to the transaction — it is the venue, not the seller. That is the
 * model this template assumes.
 *
 * A creator without a GST number is, under Indian GST law, not permitted to
 * charge GST at all — the correct document for them is a Bill of Supply, not
 * a Tax Invoice with a tax breakup. `kind: 'tax_invoice'` covers both; which
 * one renders is decided by whether the snapshot carries a supplier GSTIN,
 * not by a separate document type, since the DB's CHECK constraint on
 * project_documents.kind only knows about three values and a reader's actual
 * question — "is this a valid tax document?" — depends on the GSTIN either way.
 *
 * The GST split shown is a single combined line, not itemised CGST/SGST vs
 * IGST — that split depends on whether supplier and recipient are in the same
 * state, and creator profiles do not currently carry a state field to
 * determine that correctly. Showing a fabricated split would be worse than
 * showing an honest single line and saying so.
 */
export interface GstParty {
  name: string;
  gstin?: string | null;
  address?: string | null;
  state?: string | null;
}

export interface ReceiptSnapshot {
  kind: 'proforma' | 'receipt' | 'tax_invoice';
  number: string;
  project: { title: string; description?: string };
  parties: { issuer: string; recipient: string };
  deliverables?: string;
  amountPaise: number;
  currency: string;
  payments: Array<{ stage: string; amountPaise: number; status: string; paidAt?: string }>;
  issuedAt: string;
  /** Only present when kind === 'tax_invoice'. */
  tax?: {
    /** True when the supplier has no GST number — legally a Bill of Supply, not a Tax Invoice. */
    isBillOfSupply: boolean;
    supplier: GstParty;
    recipient: GstParty;
    ratePercent: number;
    taxableAmountPaise: number;
    taxAmountPaise: number;
  };
}

const STAGE: Record<string, string> = { advance_payment: 'Advance payment', final_payment: 'Final payment', quick_payment: 'Payment' };
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

function Party({ label, party, gap }: { label: string; party: GstParty; gap?: boolean }) {
  return (
    <View style={[styles.party, gap ? { marginRight: 12 } : {}]}>
      <Text style={styles.soft}>{label}</Text>
      <Text style={styles.name}>{party.name}</Text>
      {party.address ? <Text style={styles.soft}>{party.address}</Text> : null}
      {party.state ? <Text style={styles.soft}>{party.state}</Text> : null}
      {party.gstin ? <Text style={styles.soft}>GSTIN {party.gstin}</Text> : null}
    </View>
  );
}

function Line({ title, note, amount }: { title: string; note?: string | null; amount: string }) {
  return (
    <View style={styles.row} wrap={false}>
      <View style={{ flex: 1, paddingRight: 20 }}>
        <Text style={styles.strong}>{title}</Text>
        {note ? <Text style={styles.soft}>{note}</Text> : null}
      </View>
      <Text style={styles.amount}>{amount}</Text>
    </View>
  );
}

export function ReceiptDocument({ snapshot }: { snapshot: ReceiptSnapshot }) {
  const { kind, tax, payments } = snapshot;
  const proforma = kind === 'proforma';
  const taxed = kind === 'tax_invoice' && !!tax && !tax.isBillOfSupply;
  const title = kind === 'tax_invoice' ? (tax?.isBillOfSupply ? 'Bill of Supply' : 'Tax Invoice') : proforma ? 'Proforma Invoice' : 'Payment Receipt';
  // The snapshot calls the brand `issuer` and the creator `recipient`: the brand pays.
  const brand: GstParty = tax?.recipient ?? { name: snapshot.parties.issuer };
  const creator: GstParty = tax?.supplier ?? { name: snapshot.parties.recipient };
  const paid = payments.filter((p) => p.status === 'paid');

  return (
    <Document title={`${title} ${snapshot.number}`} author="Influnet">
      <Page size="A4" style={styles.page}>
        <View style={styles.top}>
          <Text style={styles.brand}>Influnet</Text>
          <Text style={[styles.pill, proforma ? { backgroundColor: '#ededf0', color: INK } : { backgroundColor: '#fde7f3', color: PINK }]}>
            {proforma ? 'Not a receipt' : 'Paid'}
          </Text>
        </View>

        <Text style={styles.title}>{title}</Text>
        <View style={styles.facts}>
          <View style={styles.fact}><Text style={styles.soft}>Number</Text><Text style={styles.strong}>{snapshot.number}</Text></View>
          <View style={styles.fact}><Text style={styles.soft}>Date</Text><Text style={styles.strong}>{day(snapshot.issuedAt)}</Text></View>
        </View>

        <View style={styles.parties}>
          <Party label={kind === 'receipt' ? 'Paid by' : 'From'} party={kind === 'receipt' ? brand : creator} gap />
          <Party label={kind === 'receipt' ? 'Paid to' : 'Bill to'} party={kind === 'receipt' ? creator : brand} />
        </View>

        <View style={styles.work}>
          <Text style={styles.soft}>Project</Text>
          <Text style={styles.name}>{snapshot.project.title}</Text>
          {snapshot.deliverables ? <Text style={styles.soft}>{snapshot.deliverables}</Text> : null}
        </View>

        <View style={styles.head}><Text>{proforma ? 'What this is for' : 'Payment'}</Text><Text>Amount</Text></View>
        {proforma || paid.length === 0
          ? <Line title={snapshot.project.title} note="The full agreed amount" amount={rupees(snapshot.amountPaise)} />
          : paid.map((p, i) => <Line key={i} title={STAGE[p.stage] ?? p.stage.replace(/_/g, ' ')} note={p.paidAt ? `Paid on ${day(p.paidAt)}` : null} amount={rupees(p.amountPaise)} />)}
        {taxed ? (
          <>
            <Line title="Taxable value" amount={rupees(tax.taxableAmountPaise)} />
            <Line title={`GST at ${tax.ratePercent}%`} amount={rupees(tax.taxAmountPaise)} />
          </>
        ) : null}

        <View style={styles.total} wrap={false}>
          <Text style={styles.strong}>{proforma ? 'Amount agreed' : 'Amount paid'}</Text>
          <Text style={{ fontSize: 20, lineHeight: 1.1, fontWeight: 600, letterSpacing: -0.5 }}>{rupees(snapshot.amountPaise)}</Text>
        </View>

        {proforma ? <Text style={styles.note}>This shows the price that was agreed. It is not a tax invoice and does not prove a payment.</Text> : null}
        {taxed ? (
          <Text style={styles.note}>
            GST is shown as one line. Whether it is CGST and SGST or IGST depends on whether both sides are in the same state. Confirm the split with your accountant before filing.
          </Text>
        ) : null}
        {kind === 'tax_invoice' && tax?.isBillOfSupply ? (
          <Text style={styles.note}>No GST is charged. The supplier has not registered a GST number, and an unregistered supplier may not collect GST under Indian law.</Text>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>Made with Influnet</Text>
          <Text>{snapshot.number}</Text>
        </View>
      </Page>
    </Document>
  );
}
