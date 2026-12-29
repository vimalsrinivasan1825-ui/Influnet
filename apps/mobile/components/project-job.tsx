/**
 * What the buttons on the job card do, and the small sheets some of them open:
 * write the plan, send the draft, ask for a change, "I paid another way",
 * "not received". The order of calls behind each button is runProjectAct() in
 * packages/core; every one of them is checked again by the server.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Modal, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExternalLink, FileText, ImagePlus, X } from 'lucide-react-native';
import {
  OUTSIDE_PAYMENT_METHODS, doneWords, moveCheck, outsidePaymentWay, postStage, previewAct, projectMoment, projectSide, runProjectAct,
  type ActItem, type OutsidePaymentClaim, type ProjectAct,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { payForProject } from '@/lib/project-checkout';
import { uploadImage, uploadPaymentProof, type PickedImage } from '@/lib/upload';
import { askFirst, settlePending, startPending, usePendingAct } from '@/lib/pending-act';
import { isImageUrl, isVideoUrl, type ProjectEntry, type ProjectRow } from '@/lib/project-view';
import { MethodMarks } from '@/components/payment-marks';
import { VideoBox, openLink } from '@/components/work-media';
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
  reopen_work: (who) => ({ title: 'Send the work back?', body: `This takes back your approval. ${who} reads your note and sends a new version. You have not paid for this step yet.`, send: 'Send it back', placeholder: 'What is wrong? For example: this is an old reel, please make a new one', media: false, kind: 'change' }),
};

export function useProjectJob({ project, me, partner, claim, onChanged, onRate }: {
  project: ProjectRow | undefined;
  me: string | null | undefined;
  partner: string;
  claim: OutsidePaymentClaim | null;
  onChanged: () => void;
  onRate: () => void;
}): {
  act: (a: ProjectAct) => void;
  busy: ProjectAct | null;
  error: string | null;
  sheets: ReactNode;
  /** The project to draw: as it will look, while a decision is on its way. */
  shown: ProjectRow | undefined;
  /** A decision is on its way, so the card offers no button yet. */
  waiting: boolean;
} {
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

  const pending = usePendingAct((s) => (s.now && String(s.now.projectId) === String(id) ? s.now : null));
  const phase = pending?.phase;
  // It went through: read the project again, and let its own data take over when it lands.
  const before = useRef<ProjectRow | undefined>(undefined);
  useEffect(() => {
    if (phase !== 'sent') return;
    before.current = project;
    onChanged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
  useEffect(() => {
    if (phase === 'sent' && project && project !== before.current) settlePending(String(id));
  }, [phase, project, id]);

  function clearWords() {
    setText(''); setLink(''); setFile(null); setProof(null); setReference(''); setReason('');
    posted.current = '';
  }

  /** Shown as done now, sent in five seconds unless it is taken back. */
  function later(a: ProjectAct, commit: () => Promise<string | null>, more: { note?: string; onUndo?: () => void } = {}) {
    if (!project) return;
    startPending({
      projectId: String(id), words: doneWords(a, partner), commit,
      view: previewAct(project, a, projectSide(project, me), { note: more.note, method }),
      onUndo: more.onUndo,
      // Part of it may have gone through, or the other side moved first.
      onFailed: (message) => { setError(message); onChanged(); },
    });
  }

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
    if (!project || busy || pending) return;
    setSheetAct(null);
    setError(null);
    if (COMPOSE[a]) return open(composeSheet, a);
    const sure = moveCheck(project, a, partner);
    if (sure) {
      const commit = a === 'confirm_payment'
        // The money is confirmed by the first call. If the step after it fails,
        // the card simply offers it again.
        ? async () => (await answer('confirm')) ?? (await move(a), null)
        : () => move(a);
      return askFirst({ ...sure, art: projectMoment(project, me, partner).art, onYes: () => later(a, commit) });
    }
    switch (a) {
      case 'change_deal': return router.push({ pathname: '/projects/[id]/change-requests', params: { id, propose: '1' } });
      case 'answer_change': return router.push({ pathname: '/projects/[id]/change-requests', params: { id } });
      case 'remind': return router.push({ pathname: '/reminder', params: { project: id } });
      case 'support': return router.push('/support');
      case 'rate': return onRate();
      case 'pay': return void run(a, () => payForProject(id, project.current_stage));
      case 'paid_other': return open(paySheet, a);
      case 'refuse_payment': return open(refuseSheet, a);
      case 'withdraw_payment': return later(a, () => answer('withdraw'));
      case 'agree_cancel':
        return askFirst({ title: 'Cancel this project?', body: `It closes for you and ${partner}. No money moves back by itself.`, yes: 'Cancel project', no: 'Keep it', onYes: () => later(a, () => move(a)) });
      default: return later(a, () => move(a));
    }
  }

  async function pick(kind: 'proof' | 'file') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setError('Allow photo access in your phone settings to add one.');
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: kind === 'proof' ? ['images'] : ['images', 'videos'],
      quality: 0.8,
      // An iPhone can keep screenshots as HEIC, and `quality` does not change that: the
      // upload was refused. This asks iOS for a JPEG. Not for videos, which it would
      // convert one by one while the person waits.
      ...(kind === 'proof' ? { preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible } : null),
    });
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

  // The file goes up first, while the sheet shows it. Nobody can see it until the post is made.
  const sendPost = () => run(sheetAct!, async () => {
    const a = sheetAct!;
    const again = () => open(composeSheet, a);
    const body = text.trim();
    // Accept "drive.google.com/…": the server wants a whole address.
    const url = link.trim() && !/^https?:\/\//i.test(link.trim()) ? `https://${link.trim()}` : link.trim();
    if (a === 'reopen_work') {
      if (!body) return 'Say what should change.';
      // The note and the move go together, so neither can land without the other.
      later(a, async () => {
        const res = await endpoints.updateProject(id, { action: 'reopen_work', stage_key: project!.current_stage, note: body });
        if (res.ok) clearWords();
        return res.ok ? null : res.error ?? 'Could not send it back.';
      }, { note: body, onUndo: again });
      return null;
    }
    if (!body && !url && !file) return compose!.media ? 'Write something, or add a file or a link.' : 'Say what should change.';
    const key = JSON.stringify([a, body, url, file?.uri]);
    const up = file && posted.current !== key ? await uploadImage(file, 'stage') : null;
    later(a, async () => {
      if (posted.current === key) return move(a);
      const res = await endpoints.createStageEntry(id, {
        stage_key: postStage(a, project!.current_stage), kind: compose!.kind,
        body: body || undefined, link_url: url || undefined,
        file_url: up?.url, file_name: up ? file!.fileName || (file!.video ? 'Video' : 'Photo') : undefined,
      });
      if (!res.ok) return res.error ?? 'Could not send this.';
      posted.current = key;
      const problem = await move(a);
      if (!problem) clearWords();
      return problem;
    }, { note: body || url, onUndo: again });
    return null;
  });

  const sendClaim = () => run('paid_other', async () => {
    const proof_path = proof ? await uploadPaymentProof(id, proof) : undefined;
    later('paid_other', async () => {
      const res = await endpoints.claimOutsidePayment(id, { stage_key: project!.current_stage, method, reference: reference.trim() || undefined, proof_path });
      if (res.ok) clearWords();
      return res.ok ? null : res.error ?? 'Could not send this.';
    }, { onUndo: () => open(paySheet, 'paid_other') });
    return null;
  });

  const problem = error ? <Txt variant="footnote" tone="danger" accessibilityLiveRegion="polite">{error}</Txt> : null;

  // The buttons are footers: they stay above the keyboard while the words are typed.
  const sheets = (
    <>
      <Sheet ref={composeSheet} title={compose?.title} maxHeight={0.9} footer={compose ? <>{problem}<Button label={compose.send} variant="brand" loading={busy === sheetAct} onPress={sendPost} /></> : undefined}>
        {compose ? (
          <>
            <Txt variant="callout" tone="soft">{compose.body}</Txt>
            <Field placeholder={compose.placeholder} accessibilityLabel={compose.title} value={text} onChangeText={setText} multiline maxLength={sheetAct === 'reopen_work' ? 2000 : 4000} />
            {compose.media ? (
              <>
                <FilePick file={file} label="Add a photo or video" note="From your phone, up to 100 MB" onPick={() => void pick('file')} onClear={() => setFile(null)} />
                <Field label="Or a link" placeholder="Drive, YouTube or Instagram link" value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
              </>
            ) : null}
          </>
        ) : null}
      </Sheet>

      <Sheet ref={paySheet} title="How did you pay?" maxHeight={0.9} footer={<>{problem}<Button label={`Send to ${partner}`} variant="brand" loading={busy === 'paid_other'} onPress={sendClaim} /></>}>
        <Txt variant="callout" tone="soft">{partner} checks this and confirms it. Then the project moves on.</Txt>
        <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
          {OUTSIDE_PAYMENT_METHODS.map((m) => {
            const on = method === m.key;
            return (
              <Pressable
                key={m.key}
                onPress={() => setMethod(m.key)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={m.label}
                style={{ minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1.5, borderColor: on ? t.color.brand : t.color.hairlineStrong, backgroundColor: on ? t.color.brandSoft : t.color.surfaceCard }}
              >
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: on ? 7 : 2, borderColor: on ? t.color.brand : t.color.hairlineStrong, backgroundColor: t.color.white }} />
                <Txt variant="callout" style={{ flex: 1, fontWeight: '600' }}>{m.label}</Txt>
                <MethodMarks method={m.key} />
              </Pressable>
            );
          })}
        </View>
        <FilePick file={proof} label="Add a payment screenshot" note={`Only you and ${partner} can see it`} onPick={() => void pick('proof')} onClear={() => setProof(null)} />
        <Field label="Payment ID (optional)" placeholder="UPI or bank reference" value={reference} onChangeText={setReference} maxLength={100} autoCapitalize="characters" autoCorrect={false} />
      </Sheet>

      <Sheet ref={refuseSheet} title="Not received yet?" maxHeight={0.9} footer={<>{problem}<Button label={`Tell ${partner}`} variant="brand" loading={busy === 'refuse_payment'} onPress={() => run('refuse_payment', async () => { later('refuse_payment', () => answer('reject'), { onUndo: () => open(refuseSheet, 'refuse_payment') }); return null; })} /></>}>
        <Txt variant="callout" tone="soft">{partner} is told, and can check it and send it again.</Txt>
        <Field label="What is wrong (optional)" placeholder="I don't see it in my account yet" value={reason} onChangeText={setReason} maxLength={300} multiline />
      </Sheet>
    </>
  );

  return { act, busy, error: inSheet ? null : error, sheets, shown: pending?.view ?? project, waiting: !!pending };
}

function FilePick({ file, label, note, onPick, onClear }: { file: (PickedImage & { video?: boolean }) | null; label: string; note: string; onPick: () => void; onClear: () => void }) {
  const t = useTheme();
  if (file) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, borderRadius: 20, padding: 10, borderWidth: 2, borderColor: t.color.content }}>
        {file.video
          ? <View style={{ width: 52, height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surface }}><FileText size={22} color={t.color.content} /></View>
          : <Image source={{ uri: file.uri }} contentFit="cover" style={{ width: 52, height: 52, borderRadius: 12 }} />}
        <Txt variant="callout" numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>{file.video ? 'Video added' : 'Photo added'}</Txt>
        <Pressable onPress={onClear} hitSlop={12} accessibilityRole="button" accessibilityLabel="Remove it"><X size={20} color={t.color.contentMuted} /></Pressable>
      </View>
    );
  }
  return (
    <PressableScale onPress={onPick} accessibilityRole="button" accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingHorizontal: 16, borderRadius: 20, borderWidth: 2, borderStyle: 'dashed', borderColor: t.color.hairlineStrong }}>
        <ImagePlus size={24} color={t.color.brand} strokeWidth={1.9} />
        <View style={{ flex: 1 }}>
          <Txt variant="callout" style={{ fontWeight: '600' }}>{label}</Txt>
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

/** A plan, a draft or an update: the picture or video, the words, the file or link. */
export function EntryContent({ entry, big }: { entry: ProjectEntry; big?: boolean }) {
  const t = useTheme();
  const file = entry.file_url;
  const video = !!file && isVideoUrl(file);
  const picture = !!file && !video && isImageUrl(file);
  const links = [
    file && !picture ? { url: file, label: video ? 'Open the video in your browser' : entry.file_name || 'Open the file', Icon: video ? ExternalLink : FileText } : null,
    entry.link_url ? { url: entry.link_url, label: entry.link_url.replace(/^https?:\/\/(www\.)?/, ''), Icon: ExternalLink } : null,
  ].filter((x) => x !== null);
  return (
    <View style={{ gap: 10 }}>
      {video ? <VideoBox uri={file} height={big ? 440 : 260} /> : null}
      {picture ? <Shot uri={file} label="Open the picture" height={big ? 400 : 190} /> : null}
      {entry.body ? <Txt variant={big ? 'body' : 'callout'} selectable>{entry.body}</Txt> : null}
      {links.map(({ url, label, Icon }) => (
        <Pressable
          key={url}
          onPress={() => openLink(url)}
          accessibilityRole="link"
          accessibilityLabel={`Open ${label}`}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 14, borderRadius: 18, opacity: pressed ? 0.7 : 1, backgroundColor: t.color.surface })}
        >
          <Icon size={18} color={t.color.brand} />
          <Txt variant="callout" numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>{label}</Txt>
        </Pressable>
      ))}
    </View>
  );
}
