/**
 * The bills of a project, in plain words, each made the first time it is opened.
 *
 * The PDF route needs an Authorization header, which the system browser can't
 * attach, and putting the real session token in a URL would leak it into browser
 * history. So the server is asked for a short-lived signed link to one document
 * (download-token.ts) and THAT is opened: good for ten minutes, useless afterwards.
 */
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { ChevronRight, FileClock, FileText, ReceiptIndianRupee, type LucideIcon } from 'lucide-react-native';
import { tileShadow, useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useEntitlements } from '@/lib/use-entitlements';
import { HIDE_PRO_PURCHASE } from '@/lib/use-upgrade';
import { Txt } from '@/components/ui';

type Kind = 'receipt' | 'proforma' | 'tax_invoice';
interface ProjectDocument { id: string; kind: Kind; number: string; issued_at: string; total_paise?: number | null }

const BILLS: { kind: Kind; name: string; about: string; Icon: LucideIcon; afterPayment: boolean }[] = [
  { kind: 'receipt', name: 'Payment receipt', about: 'Shows what has been paid', Icon: ReceiptIndianRupee, afterPayment: true },
  { kind: 'tax_invoice', name: 'Tax invoice', about: 'The final bill, for your accounts and GST', Icon: FileText, afterPayment: true },
  { kind: 'proforma', name: 'Bill before payment', about: 'Also called a proforma invoice. It shows the price, not that it was paid', Icon: FileClock, afterPayment: false },
];

export function ProjectDocuments({ projectId, paid, barter }: { projectId: string; paid: number; barter: boolean }) {
  const t = useTheme();
  const { data, refresh } = useFetch(
    () => endpoints.listProjectDocuments<{ documents: ProjectDocument[] }>(projectId), { cacheKey: `documents:${projectId}` },
  );
  const [busy, setBusy] = useState<Kind | null>(null);
  const { entitlements, refresh: refreshEnt } = useEntitlements();
  if (barter) return null;

  const limit = entitlements?.subscriptionsEnabled && typeof entitlements.limits.invoicesPerMonth === 'number' ? entitlements.limits.invoicesPerMonth : null;
  const used = entitlements?.usage.invoicesThisMonth ?? 0;
  const newest = (kind: Kind) => (data?.documents ?? []).find((d) => d.kind === kind);

  async function open(kind: Kind) {
    if (busy) return;
    setBusy(kind);
    try {
      const had = newest(kind);
      let id = had?.id;
      // A receipt from the advance does not know about the final payment: ask for a newer one.
      if (!id || (kind === 'receipt' && had?.total_paise != null && had.total_paise < Math.round(paid * 100))) {
        const made = await endpoints.issueProjectDocument<{ document: { id: string } }>(projectId, kind);
        if (!made.ok || !made.data?.document) {
          Alert.alert(made.status === 402 ? 'Invoice limit reached' : 'Could not make this', made.error ?? 'Please try again.');
          return;
        }
        id = made.data.document.id;
        refresh();
        refreshEnt();
      }
      const link = await endpoints.getDocumentDownloadLink<{ url: string }>(projectId, id);
      if (link.ok && link.data?.url) await WebBrowser.openBrowserAsync(link.data.url);
      else Alert.alert('Could not open this', link.error ?? 'Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: 10 }}>
      <Txt variant="title3" style={{ fontWeight: '600' }}>Bills and receipts</Txt>
      <View style={[{ borderRadius: 26, paddingHorizontal: 16, paddingVertical: 6, backgroundColor: t.color.surfaceCard }, tileShadow()]}>
        {BILLS.map(({ kind, name, about, Icon, afterPayment }, i) => {
          const doc = newest(kind);
          const locked = afterPayment && paid <= 0 && !doc;
          const note = locked ? 'Ready after the first payment' : doc ? `${doc.number}, ${new Date(doc.issued_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : about;
          return (
            <Pressable
              key={kind}
              onPress={() => void open(kind)}
              disabled={locked || !!busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: locked, busy: busy === kind }}
              accessibilityLabel={`${name}. ${note}`}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: t.color.hairline, opacity: pressed ? 0.6 : 1 })}
            >
              <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: locked ? t.color.surface : t.color.brandSoft }}>
                <Icon size={21} strokeWidth={2.1} color={locked ? t.color.contentMuted : t.color.brand} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="bodyStrong" style={{ fontWeight: '600', color: locked ? t.color.contentMuted : t.color.content }}>{name}</Txt>
                <Txt variant="footnote" tone="muted">{note}</Txt>
              </View>
              {busy === kind ? <ActivityIndicator color={t.color.brand} /> : locked ? null : <ChevronRight size={18} color={t.color.contentMuted} />}
            </Pressable>
          );
        })}
      </View>
      {limit !== null ? (
        <Txt variant="footnote" tone={used >= limit ? 'warn' : 'muted'}>
          {used} of {limit} invoices made this month{used >= limit && !HIDE_PRO_PURCHASE ? '. Pro has no limit' : ''}
        </Txt>
      ) : null}
    </View>
  );
}
