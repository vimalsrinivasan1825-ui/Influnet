/**
 * What the buttons on the job card do, and the small sheets some of them open:
 * write the plan, send the draft, ask for a change, "I paid another way",
 * "not received". The order of calls behind each button is runProjectAct() in
 * packages/core; every one of them is checked again by the server.
 */
import { useRef, useState, type ReactNode } from 'react';
import { Alert, Linking, Modal, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExternalLink, FileText, ImagePlus, X } from 'lucide-react-native';
import {
  OUTSIDE_PAYMENT_METHODS, outsidePaymentWay, postStage, projectSide, runProjectAct,
  type ActItem, type OutsidePaymentClaim, type ProjectAct,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { API_BASE_URL } from '@/lib/supabase';
import { uploadImage, uploadPaymentProof, type PickedImage } from '@/lib/upload';
import { isImageUrl, type ProjectEntry, type ProjectRow } from '@/lib/project-view';
import { Button, Field, PressableScale, Sheet, Txt, type SheetRef } from '@/components/ui';

/** Cloudinary refuses anything larger. */
const MAX_FILE_BYTES = 100 * 1024 * 1024;

interface Compose { title: string; body: string; send: string; placeholder: string; media: boolean; kind: 'submission' | 'change' }

/** The buttons that ask for words or files first. */
const COMPOSE: Partial<Record<ProjectAct, (who: string) => Compose>> = {
  write_plan: (who) => ({ title: 'Your plan', body: `${who} reads this before you shoot.`, send: 'Send the plan', placeholder: 'What you will shoot, and how it opens', media: true, kind: 'submission' }),
  send_draft: (who) => ({ title: 'Your draft', body: `${who} checks it and approves it, or asks for a change.`, send: 'Send the draft', placeholder: 'Anything they should know (optional)', media: true, kind: 'submission' }),
  send_work: (who) => ({ title: 'Your work', body: `${who} checks it and approves it, or asks for a change.`, send: 'Send the work', placeholder: 'Anything they should know (optional)', media: true, kind: 'submission' }),
  ask_change: (who) => ({ title: 'What should change?', body: `${who} gets this and sends a new version.`, send: 'Send', placeholder: 'Be specific, so one round is enough', media: false, kind: 'change' }),
  ask_draft_change: (who) => ({ title: 'What should change?', body: `${who} gets this and sends a new draft.`, send: 'Send', placeholder: 'Be specific, so one round is enough', media: false, kind: 'change' }),
};

export function useProjectJob({ project, me, partner, claim, onChanged, onRate }: {
  project: ProjectRow | undefined;
  me: string | null | undefined;
  partner: string;
  claim: OutsidePaymentClaim | null;
  onChanged: () => void;
  onRate: () => void;
}): { act: (a: ProjectAct) => void; busy: ProjectAct | null; error: string | null; sheets: ReactNode } {
  const t = useTheme();
  const router = useRouter();
  const [busy, setBusy] = useState<ProjectAct | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetAct, setSheetAct] = useState<ProjectAct | null>(null);
  const composeSheet = useRef<SheetRef>(null);
  const paySheet = useRef<SheetRef>(null);
  const refuseSheet = useRef<SheetRef>(null);

  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [file, setFile] = useState<(PickedImage & { video?: boolean }) | null>(null);
  /** A post that went through while the step after it did not: a second tap must not post it twice. */
  const posted = useRef('');
  const [method, setMethod] = useState('upi');
  const [reference, setReference] = useState('');
  const [proof, setProof] = useState<PickedImage | null>(null);
  const [reason, setReason] = useState('');

  const id = project?.id ?? '';
  const inSheet = sheetAct !== null;

  async function run(a: ProjectAct, work: () => Promise<string | null>) {
    if (busy) return;
    setBusy(a);
    setError(null);
    const message = await work().catch((e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.'));
    setBusy(null);
    if (message) {
      setError(message);
      // Part of it may have gone through, or the other side moved first.
      onChanged();
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    composeSheet.current?.close();
    paySheet.current?.close();
    refuseSheet.current?.close();
    setText(''); setLink(''); setFile(null); setProof(null); setReference(''); setReason('');
    posted.current = '';
    onChanged();
  }

  /** Read fresh each time: the first read also creates the checklist. */
  async function move(a: ProjectAct): Promise<string | null> {
    const list = await endpoints.listStageItems<{ items: ActItem[] }>(id);
    if (!list.ok) return list.error ?? 'Could not load this step.';
    return runProjectAct({
      act: a,
      stage: project!.current_stage,
      side: projectSide(project!, me),
      items: list.data?.items ?? [],
      tick: (item_id) => endpoints.updateStageItem(id, { item_id, done: true }),
      patch: (body) => endpoints.updateProject(id, body),
    });
  }

  const answer = async (action: 'confirm' | 'reject' | 'withdraw') => {
    if (!claim) return 'This payment changed. Pull down to refresh.';
    const res = await endpoints.answerOutsidePayment(id, { claim_id: claim.id, action, reason: action === 'reject' ? reason.trim() || undefined : undefined });
    return res.ok ? null : res.error ?? 'Could not save this.';
  };

  function open(sheet: React.RefObject<SheetRef | null>, a: ProjectAct) {
    setError(null);
    if (a !== sheetAct) { setText(''); setLink(''); setFile(null); posted.current = ''; }
    setSheetAct(a);
    sheet.current?.expand();
  }

  function act(a: ProjectAct) {
    if (!project || busy) return;
    setSheetAct(null);
    setError(null);
    if (COMPOSE[a]) return open(composeSheet, a);
    switch (a) {
      case 'change_deal': return router.push({ pathname: '/projects/[id]/change-requests', params: { id, propose: '1' } });
      case 'answer_change': return router.push({ pathname: '/projects/[id]/change-requests', params: { id } });
      case 'remind': return router.push({ pathname: '/reminder', params: { project: id } });
      case 'support': return router.push('/support');
      case 'rate': return onRate();
      case 'pay': return void WebBrowser.openBrowserAsync(`${API_BASE_URL}/dashboard/projects/${id}`).then(onChanged);
      case 'paid_other': return open(paySheet, a);
      case 'refuse_payment': return open(refuseSheet, a);
      case 'withdraw_payment': return void run(a, () => answer('withdraw'));
      case 'confirm_payment':
        return Alert.alert(
          `Confirm ₹${(claim?.amount ?? 0).toLocaleString('en-IN')}?`,
          'Only confirm if the money is in your account. You cannot undo this.',
          [{ text: 'Not yet', style: 'cancel' }, {
            text: 'Yes, I got it',
            // The money is confirmed by the first call. If the step after it fails,
            // the card simply offers it again.
            onPress: () => void run(a, async () => (await answer('confirm')) ?? (await move(a), null)),
          }],
        );
      case 'agree_cancel':
        return Alert.alert('Cancel this project?', `It closes for you and ${partner}. No money moves back by itself.`, [
          { text: 'Keep it', style: 'cancel' }, { text: 'Cancel project', style: 'destructive', onPress: () => void run(a, () => move(a)) },
        ]);
      default: return void run(a, () => move(a));
    }
  }

  async function pick(kind: 'proof' | 'file') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setError('Allow photo access in your phone settings to add one.');
    // Below 1 so an iPhone photo is turned into a JPEG the server accepts.
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: kind === 'proof' ? ['images'] : ['images', 'videos'], quality: 0.8 });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    if (a.fileSize && a.fileSize > MAX_FILE_BYTES) return setError('That file is over 100 MB. Put it on Drive and paste the link.');
    setError(null);
    posted.current = '';
    const picked = { uri: a.uri, fileName: a.fileName, mimeType: a.mimeType ?? (a.type === 'video' ? 'video/mp4' : null) };
    if (kind === 'proof') setProof(picked);
    else setFile({ ...picked, video: a.type === 'video' });
  }

  const compose = sheetAct ? COMPOSE[sheetAct]?.(partner) : undefined;

  const sendPost = () => run(sheetAct!, async () => {
    const a = sheetAct!;
    const body = text.trim();
    // Accept "drive.google.com/…": the server wants a whole address.
    const url = link.trim() && !/^https?:\/\//i.test(link.trim()) ? `https://${link.trim()}` : link.trim();
    if (!body && !url && !file) return compose!.media ? 'Write something, or add a file or a link.' : 'Say what should change.';
    const key = JSON.stringify([a, body, url, file?.uri]);
    if (posted.current !== key) {
      const up = file ? await uploadImage(file, 'stage') : null;
      const res = await endpoints.createStageEntry(id, {
        stage_key: postStage(a, project!.current_stage), kind: compose!.kind,
        body: body || undefined, link_url: url || undefined,
        file_url: up?.url, file_name: up ? file!.fileName || (file!.video ? 'Video' : 'Photo') : undefined,
      });
      if (!res.ok) return res.error ?? 'Could not send this.';
      posted.current = key;
    }
    return move(a);
  });

  const sendClaim = () => run('paid_other', async () => {
    const proof_path = proof ? await uploadPaymentProof(id, proof) : undefined;
    const res = await endpoints.claimOutsidePayment(id, { stage_key: project!.current_stage, method, reference: reference.trim() || undefined, proof_path });
    return res.ok ? null : res.error ?? 'Could not send this.';
  });

  const problem = error ? <Txt variant="footnote" tone="danger" accessibilityLiveRegion="polite">{error}</Txt> : null;

  const sheets = (
    <>
      <Sheet ref={composeSheet} title={compose?.title}>
        {compose ? (
          <>
            <Txt variant="callout" tone="soft">{compose.body}</Txt>
            <Field placeholder={compose.placeholder} accessibilityLabel={compose.title} value={text} onChangeText={setText} multiline maxLength={4000} />
            {compose.media ? (
              <>
                <FilePick file={file} label="Add a photo or video" note="From your phone, up to 100 MB" onPick={() => void pick('file')} onClear={() => setFile(null)} />
                <Field label="Or a link" placeholder="Drive, YouTube or Instagram link" value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
              </>
            ) : null}
            {problem}
            <Button label={compose.send} variant="brand" loading={busy === sheetAct} onPress={sendPost} />
          </>
        ) : null}
      </Sheet>

      <Sheet ref={paySheet} title="How did you pay?">
        <Txt variant="callout" tone="soft">{partner} checks this and confirms it. Then the project moves on.</Txt>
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
                style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 17, borderRadius: 22, backgroundColor: on ? t.color.content : t.color.surface }}
              >
                <Txt variant="callout" style={{ fontWeight: '700', color: on ? t.color.white : t.color.content }}>{m.label}</Txt>
              </Pressable>
            );
          })}
        </View>
        <FilePick file={proof} label="Add a payment screenshot" note={`Only you and ${partner} can see it`} onPick={() => void pick('proof')} onClear={() => setProof(null)} />
        <Field label="Payment ID (optional)" placeholder="UPI or bank reference" value={reference} onChangeText={setReference} maxLength={100} autoCapitalize="characters" autoCorrect={false} />
        {problem}
        <Button label={`Send to ${partner}`} variant="brand" loading={busy === 'paid_other'} onPress={sendClaim} />
      </Sheet>

      <Sheet ref={refuseSheet} title="Not received yet?">
        <Txt variant="callout" tone="soft">{partner} is told, and can check it and send it again.</Txt>
        <Field label="What is wrong (optional)" placeholder="I don't see it in my account yet" value={reason} onChangeText={setReason} maxLength={300} multiline />
        {problem}
        <Button label={`Tell ${partner}`} variant="brand" loading={busy === 'refuse_payment'} onPress={() => run('refuse_payment', () => answer('reject'))} />
      </Sheet>
    </>
  );

  return { act, busy, error: inSheet ? null : error, sheets };
}

function FilePick({ file, label, note, onPick, onClear }: { file: (PickedImage & { video?: boolean }) | null; label: string; note: string; onPick: () => void; onClear: () => void }) {
  const t = useTheme();
  if (file) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, borderRadius: 20, padding: 10, borderWidth: 2, borderColor: t.color.content }}>
        {file.video
          ? <View style={{ width: 52, height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surface }}><FileText size={22} color={t.color.content} /></View>
          : <Image source={{ uri: file.uri }} contentFit="cover" style={{ width: 52, height: 52, borderRadius: 12 }} />}
        <Txt variant="callout" numberOfLines={1} style={{ flex: 1, fontWeight: '700' }}>{file.video ? 'Video added' : 'Photo added'}</Txt>
        <Pressable onPress={onClear} hitSlop={12} accessibilityRole="button" accessibilityLabel="Remove it"><X size={20} color={t.color.contentMuted} /></Pressable>
      </View>
    );
  }
  return (
    <PressableScale onPress={onPick} accessibilityRole="button" accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingHorizontal: 16, borderRadius: 20, borderWidth: 2, borderStyle: 'dashed', borderColor: t.color.hairlineStrong }}>
        <ImagePlus size={24} color={t.color.brand} strokeWidth={1.9} />
        <View style={{ flex: 1 }}>
          <Txt variant="callout" style={{ fontWeight: '700' }}>{label}</Txt>
          <Txt variant="footnote" tone="muted">{note}</Txt>
        </View>
      </View>
    </PressableScale>
  );
}

/** A picture that opens full screen. */
function Shot({ uri, cacheKey, label, height = 190 }: { uri: string; cacheKey?: string; label: string; height?: number }) {
  const insets = useSafeAreaInsets();
  const [full, setFull] = useState(false);
  const source = { uri, cacheKey };
  return (
    <>
      <PressableScale onPress={() => setFull(true)} accessibilityRole="imagebutton" accessibilityLabel={label}>
        <Image source={source} contentFit="cover" contentPosition="top" transition={150} style={{ width: '100%', height, borderRadius: 22 }} />
      </PressableScale>
      <Modal visible={full} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setFull(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.94)' }} onPress={() => setFull(false)} accessibilityRole="button" accessibilityLabel="Close">
          <Image source={source} contentFit="contain" style={{ flex: 1, marginTop: insets.top + 52, marginBottom: insets.bottom + 16 }} />
          <View style={{ position: 'absolute', top: insets.top + 12, right: 18 }}><X size={26} color="#ffffff" /></View>
        </Pressable>
      </Modal>
    </>
  );
}

/** What the brand sent as proof, on the creator's job card. */
export function PaymentProof({ claim, tone }: { claim: OutsidePaymentClaim; tone: string }) {
  return (
    <View style={{ gap: 8 }}>
      {/* The link is signed again on every load; the file behind a claim never changes. */}
      {claim.proof_url
        ? <Shot uri={claim.proof_url} cacheKey={`payment-proof:${claim.id}`} label="Open the payment screenshot" />
        : <Txt variant="footnote" style={{ color: tone }}>No screenshot was added.</Txt>}
      {claim.reference ? <Txt variant="footnote" selectable style={{ color: tone }}>Paid {outsidePaymentWay(claim.method)}. ID: {claim.reference}</Txt> : null}
    </View>
  );
}

/** A plan, a draft or an update: the words, the picture, the file or link. */
export function EntryContent({ entry, onCard }: { entry: ProjectEntry; onCard?: boolean }) {
  const t = useTheme();
  const ink = onCard ? t.color.white : t.color.content;
  const links = [
    entry.file_url && !isImageUrl(entry.file_url) ? { url: entry.file_url, label: entry.file_name || 'Open the file', Icon: FileText } : null,
    entry.link_url ? { url: entry.link_url, label: entry.link_url.replace(/^https?:\/\/(www\.)?/, ''), Icon: ExternalLink } : null,
  ].filter((x) => x !== null);
  return (
    <View style={{ gap: 10 }}>
      {entry.file_url && isImageUrl(entry.file_url) ? <Shot uri={entry.file_url} label="Open the picture" /> : null}
      {entry.body ? (
        <View style={onCard ? { borderRadius: 18, padding: 14, backgroundColor: 'rgba(0,0,0,0.24)' } : undefined}>
          <Txt variant="callout" selectable style={{ color: ink }}>{entry.body}</Txt>
        </View>
      ) : null}
      {links.map(({ url, label, Icon }) => (
        <Pressable
          key={url}
          onPress={() => void Linking.openURL(url).catch(() => Alert.alert('Could not open it', url))}
          accessibilityRole="link"
          accessibilityLabel={`Open ${label}`}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: 18, opacity: pressed ? 0.7 : 1, backgroundColor: onCard ? 'rgba(255,255,255,0.18)' : t.color.surface })}
        >
          <Icon size={18} color={ink} />
          <Txt variant="callout" numberOfLines={1} style={{ flex: 1, fontWeight: '700', color: ink }}>{label}</Txt>
        </Pressable>
      ))}
    </View>
  );
}
