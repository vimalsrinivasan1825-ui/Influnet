/**
 * The project terms, ready to send. It opens three quarters up the screen on what
 * the request or the campaign already said, so the work left is to correct it, not
 * to type it again. The send button stays put; everything above it scrolls.
 *
 * Sending commits nothing: the other side accepts, and that creates the project.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check, Sparkles } from 'lucide-react-native';
import { endpoints } from '@/lib/api';
import type { DealBrief } from '@/lib/deal-brief';
import { formatCurrency } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import { DateField } from '@/components/date-field';
import { Button, Field, SegmentedControl, Sheet, Txt, type SheetRef } from '@/components/ui';

export interface DealTerms {
  title: string;
  description: string | null;
  budget: number | null;
  advance: number | null;
  dueDate: string | null;
  flowKey: string;
  deliverables: string | null;
  isBarter: boolean;
  barterDetails: string | null;
}

type Flow = 'full' | 'short_pay_after' | 'short_pay_before';

interface Form {
  title: string;
  description: string;
  deliverables: string;
  budget: string;
  advance: string;
  dueDate: string;
  flow: Flow;
  isBarter: boolean;
  barterDetails: string;
}

const EMPTY: Form = {
  title: '', description: '', deliverables: '', budget: '', advance: '', dueDate: '',
  flow: 'short_pay_after', isBarter: false, barterDetails: '',
};

const digits = (text: string) => (text.trim() ? Number(text.replace(/[^0-9.-]/g, '')) : undefined);

const fromBrief = (b: DealBrief): Form => ({
  ...EMPTY, title: b.title, description: b.description, deliverables: b.deliverables,
  budget: b.budget ? String(b.budget) : '', dueDate: b.dueDate,
});

const fromTerms = (x: DealTerms): Form => ({
  title: x.title,
  description: x.description ?? '',
  deliverables: x.deliverables ?? '',
  budget: x.budget ? String(x.budget) : '',
  advance: x.advance ? String(x.advance) : '',
  dueDate: x.dueDate ?? '',
  flow: x.flowKey === 'short_pay_after' || x.flowKey === 'short_pay_before' ? x.flowKey : 'full',
  isBarter: x.isBarter,
  barterDetails: x.barterDetails ?? '',
});

/** What is wrong with the form, or null. The same rules the server holds (propose_project). */
function problemWith(f: Form): string | null {
  const budget = digits(f.budget);
  const advance = digits(f.advance);
  if (!f.title.trim()) return 'Give the project a title.';
  if (!f.isBarter && budget !== undefined && (!Number.isFinite(budget) || budget < 0)) return 'Budget must be a positive number.';
  if (f.flow === 'full') {
    if (advance !== undefined && (!Number.isFinite(advance) || advance < 0)) return 'Advance must be a positive number.';
    if (budget !== undefined && advance !== undefined && advance > budget) return 'The advance can’t be more than the total budget.';
    return null;
  }
  if (!f.isBarter && !budget) return 'Add a budget, or mark this as a barter.';
  if (!f.dueDate.trim()) return 'Pick a delivery date.';
  if (f.isBarter && !f.barterDetails.trim()) return 'Say what is being exchanged.';
  return null;
}

export function TermsSheet({
  sheetRef,
  conversationId,
  requestId,
  brief,
  counter,
  partner,
  onSent,
}: {
  sheetRef: RefObject<SheetRef | null>;
  conversationId: string;
  /** The proposal hangs off the request, so nothing can be sent without it. */
  requestId: string | null;
  /** undefined while it is still being looked up. */
  brief: DealBrief | null | undefined;
  /** Editing the other side's terms: their proposal is closed first, then this one goes out. */
  counter: { proposalId: string; terms: DealTerms } | null;
  partner: { name?: string | null; role?: string | null; verified_badge?: boolean | null } | null;
  onSent: () => void;
}) {
  const t = useTheme();
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The proposal being answered is already closed: a retry must not close it again. */
  const closed = useRef<string | null>(null);

  // Filled once per source. Closing the sheet and opening it again keeps the edits.
  const source = counter ? `counter:${counter.proposalId}` : brief?.key ?? null;
  const filled = useRef<string | null>(null);
  useEffect(() => {
    if (!source || filled.current === source) return;
    filled.current = source;
    setForm(counter ? fromTerms(counter.terms) : fromBrief(brief!));
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  const set = (patch: Partial<Form>) => {
    setForm((now) => ({ ...now, ...patch }));
    if (error) setError(null);
  };

  const waiting = !counter && brief === undefined;
  const isShort = form.flow !== 'full';
  const iAmBrand = partner?.role === 'influencer';
  const them = partner?.name || (iAmBrand ? 'The creator' : 'The brand');
  const budget = form.isBarter ? 0 : digits(form.budget);

  async function send() {
    if (!requestId || busy) return;
    const problem = problemWith(form);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);

    if (counter && closed.current !== counter.proposalId) {
      const res = await endpoints.respondToDeal(conversationId, {
        proposal_id: counter.proposalId, action: 'decline', note: 'Counter-proposal sent',
      });
      if (!res.ok) {
        setBusy(false);
        setError(res.error);
        return;
      }
      closed.current = counter.proposalId;
    }

    const res = await endpoints.updateDeal(conversationId, {
      collab_request_id: requestId,
      title: form.title.trim(),
      description: form.description.trim() || undefined,
      flow_key: form.flow,
      budget,
      // An advance only means something in the full flow; the short ones pay the
      // whole budget at their one payment step (short_flow_no_advance).
      advance_amount: isShort ? undefined : digits(form.advance),
      due_date: form.dueDate.trim() || undefined,
      deliverables: form.deliverables.trim() || undefined,
      is_barter: isShort && form.isBarter ? true : undefined,
      barter_details: isShort && form.isBarter ? form.barterDetails.trim() : undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    sheetRef.current?.close();
    onSent();
  }

  const heading = (text: string) => (
    <Txt variant="title3" style={{ marginTop: t.spacing.sm }}>{text}</Txt>
  );

  const footer = waiting ? undefined : (
    <>
      {error ? <Txt variant="footnote" tone="danger" center>{error}</Txt> : null}
      <Button label="Send these terms" onPress={send} disabled={busy} loading={busy} />
    </>
  );

  return (
    <Sheet ref={sheetRef} title={counter ? 'Edit the terms' : 'Project terms'} snapPoints={['75%']} footer={footer}>
      {waiting ? (
        <ActivityIndicator color={t.color.contentMuted} style={{ marginVertical: 40 }} />
      ) : (
        <>
          {brief && !counter ? (
            <View style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: 18, backgroundColor: t.color.surfaceMuted }}>
              <Sparkles size={18} color={t.color.brand} style={{ marginTop: 1 }} />
              <Txt variant="footnote" tone="soft" style={{ flex: 1 }}>
                Filled in from the {brief.from}. Change anything you like, then send it.
              </Txt>
            </View>
          ) : null}
          <Txt variant="footnote" tone="muted">
            {them} can accept or decline. The project starts only when they accept.
          </Txt>
          {iAmBrand && !partner?.verified_badge ? (
            <Txt variant="footnote" tone="warn">
              {them} hasn&apos;t confirmed they control the social accounts on their profile.
            </Txt>
          ) : null}

          {heading('The work')}
          <Field label="Title" placeholder="Diwali reel series" value={form.title} onChangeText={(title) => set({ title })} />
          <Field
            label="What's involved (optional)"
            placeholder="Two 30-second reels featuring the new range, shot at home."
            value={form.description}
            onChangeText={(description) => set({ description })}
            multiline
          />
          <Field
            label="Deliverables (optional)"
            placeholder="2 reels, 1 story"
            value={form.deliverables}
            onChangeText={(deliverables) => set({ deliverables })}
            multiline
          />

          {heading('Date and money')}
          <DateField
            label={isShort ? 'Delivery date' : 'Delivery date (optional)'}
            value={form.dueDate}
            onChange={(dueDate) => set({ dueDate })}
          />
          {isShort && form.isBarter ? null : (
            <Field
              label={isShort ? 'Budget (₹)' : 'Total budget (₹, optional)'}
              placeholder="50000"
              value={form.budget}
              onChangeText={(v) => set({ budget: v })}
              keyboardType="number-pad"
              hint={budget && budget > 0 ? formatCurrency(budget) : undefined}
            />
          )}
          {isShort ? (
            <>
              <Pressable
                onPress={() => set({ isBarter: !form.isBarter })}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: form.isBarter }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}
              >
                <View
                  style={{
                    width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center',
                    borderColor: form.isBarter ? t.color.brand : t.color.hairlineStrong,
                    backgroundColor: form.isBarter ? t.color.brand : 'transparent',
                  }}
                >
                  {form.isBarter ? <Check size={14} color={t.color.white} /> : null}
                </View>
                <Txt variant="callout">This is a barter (no cash)</Txt>
              </Pressable>
              {form.isBarter ? (
                <Field
                  label="What's being exchanged?"
                  placeholder="The product, in return for the content"
                  value={form.barterDetails}
                  onChangeText={(barterDetails) => set({ barterDetails })}
                  multiline
                />
              ) : null}
            </>
          ) : (
            <Field
              label="Advance payment (₹, optional)"
              placeholder="15000"
              value={form.advance}
              onChangeText={(advance) => set({ advance })}
              keyboardType="number-pad"
              hint="Paid up front. It can't be more than the total."
            />
          )}

          {heading('How payment works')}
          <SegmentedControl
            segments={[
              { value: 'short_pay_after', label: 'Deliver first' },
              { value: 'short_pay_before', label: 'Pay first' },
            ]}
            value={isShort ? (form.flow as 'short_pay_after') : ('' as 'short_pay_after')}
            onChange={(flow) => set({ flow, advance: '' })}
          />
          <Txt variant="footnote" tone="muted">
            {form.flow === 'short_pay_before'
              ? iAmBrand ? 'You pay first, then they deliver.' : 'They pay first, then you deliver.'
              : form.flow === 'short_pay_after'
                ? iAmBrand ? 'They deliver first, then you pay.' : 'You deliver first, then they pay.'
                : 'The full 12-stage project, with an advance and a final payment.'}
          </Txt>
          <Pressable
            onPress={() => set(isShort ? { flow: 'full', isBarter: false } : { flow: 'short_pay_after', advance: '' })}
            accessibilityRole="button"
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Txt variant="footnote" style={{ color: t.color.brand, fontWeight: '700' }}>
              {isShort ? 'Use the full 12-stage project' : 'Back to the quick project'}
            </Txt>
          </Pressable>
        </>
      )}
    </Sheet>
  );
}
