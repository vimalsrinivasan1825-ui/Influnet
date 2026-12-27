/**
 * The payment step: Razorpay, or "I paid another way" with a screenshot that
 * the creator checks. Razorpay confirms itself; anything else opens the step
 * only when the creator says the money arrived (migration 230).
 */
import { useState } from 'react';
import { Alert, Modal, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronRight, Clock, CreditCard, ImagePlus, Wallet, X } from 'lucide-react-native';
import { OUTSIDE_PAYMENT_METHODS, outsidePaymentWay, type OutsidePaymentClaim } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { API_BASE_URL } from '@/lib/supabase';
import { timeAgo } from '@/lib/format';
import { uploadPaymentProof, type PickedImage } from '@/lib/upload';
import { Button, Card, Field, PressableScale, Txt } from '@/components/ui';

const money = (rupees: number | null) => (rupees == null ? 'the agreed amount' : `₹${rupees.toLocaleString('en-IN')}`);

export function PaymentStep({ projectId, stage, due, isOwner, partner, claim, onChanged }: {
  projectId: string;
  stage: string;
  due: number | null;
  isOwner: boolean;
  partner: string;
  claim: OutsidePaymentClaim | null;
  onChanged: () => void;
}) {
  const t = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const [method, setMethod] = useState<string>('upi');
  const [reference, setReference] = useState('');
  const [proof, setProof] = useState<PickedImage | null>(null);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');

  async function run(key: string, work: () => Promise<string | null>) {
    if (busy) return;
    setBusy(key);
    setError(null);
    const message = await work().catch((e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.'));
    setBusy(null);
    if (message) {
      setError(message);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setForm(false);
    setRefusing(false);
    setProof(null);
    setReference('');
    setReason('');
    onChanged();
  }

  async function pickProof() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError('Allow photo access in your phone settings to add a screenshot.');
      return;
    }
    // Below 1 so an iPhone photo is turned into a JPEG the server accepts.
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (res.canceled || !res.assets[0]) return;
    setError(null);
    setProof({ uri: res.assets[0].uri, fileName: res.assets[0].fileName, mimeType: res.assets[0].mimeType });
  }

  const send = () => run('send', async () => {
    const proof_path = proof ? await uploadPaymentProof(projectId, proof) : undefined;
    const res = await endpoints.claimOutsidePayment(projectId, {
      stage_key: stage, method, reference: reference.trim() || undefined, proof_path,
    });
    return res.ok ? null : res.error ?? 'Could not send this.';
  });

  const answer = (action: 'confirm' | 'reject' | 'withdraw') => run(action, async () => {
    const res = await endpoints.answerOutsidePayment(projectId, {
      claim_id: claim!.id, action, reason: action === 'reject' ? reason.trim() || undefined : undefined,
    });
    return res.ok ? null : res.error ?? 'Could not save this.';
  });

  const pending = claim?.status === 'pending';
  const problem = error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null;
  const shell = { borderRadius: 24, padding: 18, gap: t.spacing.md } as const;

  if (claim?.status === 'confirmed') {
    return (
      <Card style={shell}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
          <Check size={18} color={t.color.ok} strokeWidth={2.6} />
          <Txt variant="bodyStrong" style={{ flex: 1 }}>{money(claim.amount)} paid {outsidePaymentWay(claim.method)}</Txt>
        </View>
        <Txt variant="footnote" tone="muted">{isOwner ? partner : 'You'} confirmed it{claim.answered_at ? ` ${timeAgo(claim.answered_at)}` : ''}.</Txt>
        <Proof claim={claim} />
      </Card>
    );
  }

  if (pending) {
    return (
      <Card style={shell}>
        <View style={{ gap: 4 }}>
          <Txt variant="title3">
            {isOwner ? `Waiting for ${partner} to confirm` : `Did you get ${money(claim.amount)}?`}
          </Txt>
          <Txt variant="footnote" tone="soft">
            {isOwner
              ? `You said you paid ${money(claim.amount)} ${outsidePaymentWay(claim.method)}, ${timeAgo(claim.created_at)}. This step opens when they confirm.`
              : `${partner} says they paid ${outsidePaymentWay(claim.method)}, ${timeAgo(claim.created_at)}. Check your account before you confirm.`}
          </Txt>
        </View>
        {claim.reference ? <Txt variant="footnote">Reference: {claim.reference}</Txt> : null}
        <Proof claim={claim} />
        {!isOwner && !claim.proof_url ? <Txt variant="footnote" tone="muted">No screenshot was added.</Txt> : null}

        {isOwner ? (
          <Button label="Take it back" variant="secondary" size="md" loading={busy === 'withdraw'} onPress={() => answer('withdraw')} />
        ) : refusing ? (
          <>
            <Field
              label={`Tell ${partner} what is wrong (optional)`}
              placeholder="I don't see it in my account yet"
              value={reason}
              onChangeText={setReason}
              maxLength={300}
              multiline
            />
            <Button label="Send" loading={busy === 'reject'} onPress={() => answer('reject')} />
            <Button label="Go back" variant="ghost" size="md" onPress={() => setRefusing(false)} />
          </>
        ) : (
          <>
            <Button
              label="Yes, I got it"
              icon={<Check size={17} color={t.color.white} strokeWidth={2.6} />}
              loading={busy === 'confirm'}
              onPress={() => Alert.alert(
                `Confirm ${money(claim.amount)}?`,
                'Only confirm if the money is in your account. You cannot undo this.',
                [{ text: 'Not yet', style: 'cancel' }, { text: 'Yes, I got it', onPress: () => void answer('confirm') }],
              )}
            />
            <Button label="Not received" variant="secondary" size="md" disabled={!!busy} onPress={() => setRefusing(true)} />
          </>
        )}
        {problem}
      </Card>
    );
  }

  if (!isOwner) {
    return (
      <Card style={shell}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
          <Clock size={18} color={t.color.contentMuted} />
          <Txt variant="callout" style={{ flex: 1 }}>Waiting for {partner} to pay {money(due)}</Txt>
        </View>
        <Txt variant="footnote" tone="muted">
          If they pay you directly, they can send the proof here and you confirm it.
        </Txt>
      </Card>
    );
  }

  return (
    <Card style={shell}>
      <Txt variant="title3">Pay {money(due)}</Txt>
      {claim?.status === 'rejected' ? (
        <View style={{ backgroundColor: t.color.dangerSoft, borderRadius: 16, padding: 14, gap: 2 }}>
          <Txt variant="footnote" style={{ fontWeight: '700' }}>{partner} has not received it</Txt>
          <Txt variant="footnote" tone="soft">{claim.reject_reason || 'Check the payment, then send it again.'}</Txt>
        </View>
      ) : null}

      <Choice
        icon={<CreditCard size={20} color={t.color.brand} strokeWidth={1.9} />}
        title="Pay with Razorpay"
        note="Opens the website. Confirmed by itself."
        onPress={() => void WebBrowser.openBrowserAsync(`${API_BASE_URL}/dashboard/projects/${projectId}`).then(onChanged)}
      />
      <Choice
        icon={<Wallet size={20} color={t.color.brand} strokeWidth={1.9} />}
        title="I paid another way"
        note={`UPI, card, bank or cash. ${partner} confirms it.`}
        open={form}
        onPress={() => setForm((v) => !v)}
      />

      {form ? (
        <View style={{ gap: t.spacing.md }}>
          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" style={{ fontWeight: '700' }}>How did you pay?</Txt>
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {OUTSIDE_PAYMENT_METHODS.map((m) => {
                const on = method === m.key;
                return (
                  <Pressable
                    key={m.key}
                    onPress={() => setMethod(m.key)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={m.label}
                    style={{
                      minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22,
                      borderWidth: 1, borderColor: on ? t.color.content : t.color.hairlineStrong,
                      backgroundColor: on ? t.color.content : t.color.surfaceCard,
                    }}
                  >
                    <Txt variant="footnote" style={{ fontWeight: '700', color: on ? t.color.white : t.color.content }}>{m.label}</Txt>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {proof ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
              <Image source={{ uri: proof.uri }} contentFit="cover" style={{ width: 60, height: 76, borderRadius: 12 }} />
              <Txt variant="footnote" style={{ flex: 1, fontWeight: '700' }}>Screenshot added</Txt>
              <Pressable onPress={() => setProof(null)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Remove screenshot">
                <X size={20} color={t.color.contentMuted} />
              </Pressable>
            </View>
          ) : (
            <PressableScale onPress={() => void pickProof()} accessibilityRole="button" accessibilityLabel="Add a payment screenshot">
              <View style={{ alignItems: 'center', gap: 6, paddingVertical: 20, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.color.hairlineStrong }}>
                <ImagePlus size={24} color={t.color.brand} strokeWidth={1.8} />
                <Txt variant="footnote" style={{ fontWeight: '700' }}>Add a payment screenshot</Txt>
                <Txt variant="caption" tone="muted">Only you and {partner} can see it</Txt>
              </View>
            </PressableScale>
          )}

          <Field
            label="Transaction ID (optional)"
            placeholder="UPI or bank reference"
            value={reference}
            onChangeText={setReference}
            maxLength={100}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <Button label="Send for confirmation" loading={busy === 'send'} onPress={send} />
        </View>
      ) : null}
      {problem}
    </Card>
  );
}

function Choice({ icon, title, note, open, onPress }: { icon: React.ReactNode; title: string; note: string; open?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }}>
      <View
        style={{
          flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18,
          borderWidth: 1.5, borderColor: open ? t.color.brand : t.color.hairline,
        }}
      >
        {icon}
        <View style={{ flex: 1, gap: 1 }}>
          <Txt variant="callout" style={{ fontWeight: '700' }}>{title}</Txt>
          <Txt variant="caption" tone="muted">{note}</Txt>
        </View>
        <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
          <ChevronRight size={18} color={t.color.contentMuted} />
        </View>
      </View>
    </PressableScale>
  );
}

/** The screenshot, small; tap for the whole thing. */
function Proof({ claim }: { claim: OutsidePaymentClaim }) {
  const insets = useSafeAreaInsets();
  const [full, setFull] = useState(false);
  if (!claim.proof_url) return null;
  // The link is signed again on every load; the file behind a claim never changes.
  const source = { uri: claim.proof_url, cacheKey: `payment-proof:${claim.id}` };
  return (
    <>
      <PressableScale onPress={() => setFull(true)} accessibilityRole="imagebutton" accessibilityLabel="Open the payment screenshot">
        <Image source={source} contentFit="cover" contentPosition="top" transition={150} style={{ width: '100%', height: 180, borderRadius: 18 }} />
      </PressableScale>
      <Modal visible={full} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setFull(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.94)' }} onPress={() => setFull(false)} accessibilityRole="button" accessibilityLabel="Close the screenshot">
          <Image source={source} contentFit="contain" style={{ flex: 1, marginTop: insets.top + 52, marginBottom: insets.bottom + 16 }} />
          <View style={{ position: 'absolute', top: insets.top + 12, right: 18 }}>
            <X size={26} color="#ffffff" />
          </View>
        </Pressable>
      </Modal>
    </>
  );
}
