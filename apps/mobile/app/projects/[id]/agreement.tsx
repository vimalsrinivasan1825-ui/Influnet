/**
 * The written agreement: pick a template, change the words, send it. The other side
 * reads it here and slides to agree. The work, the money and the date always come
 * from the project itself (packages/core/src/project-agreement.ts).
 */
import { useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Check, FileSignature, Plus, Share2, X } from 'lucide-react-native';
import {
  AGREEMENT_TEMPLATES, agreementTerms, agreementYes, flowOf, projectSide, readAgreements, writeAgreement, type AgreementTemplate,
} from '@influnet/core';
import { tileShadow, useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useProjectLive } from '@/lib/realtime';
import { askFirst, startPending, usePendingAct } from '@/lib/pending-act';
import { partnerOf, type ProjectEntry, type ProjectRow } from '@/lib/project-view';
import { Button, ErrorState, Field, KeyboardAvoider, PressableScale, ScreenScroll, SkeletonCard, SlideToConfirm, StickyFooter, Txt } from '@/components/ui';

type Clause = { title: string; body: string };
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function AgreementScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useSession((s) => s.profile?.id);
  const [template, setTemplate] = useState<AgreementTemplate | null>(null);
  const [clauses, setClauses] = useState<Clause[]>([]);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pending = usePendingAct((s) => !!s.now && String(s.now.projectId) === String(id));

  const deal = useFetch(() => endpoints.getProject<{ project: ProjectRow }>(id), { cacheKey: `project:${id}` });
  const feed = useFetch(() => endpoints.listStageEntries<{ entries: ProjectEntry[] }>(id), { cacheKey: `project-entries:${id}` });
  useProjectLive(id, () => { deal.revalidate(); feed.revalidate(); });

  const project = deal.data?.project;
  if (!project || !feed.data) {
    const error = deal.error ?? feed.error;
    return <ScreenScroll>{error ? <ErrorState message={error} onRetry={() => { deal.refresh(); feed.refresh(); }} /> : <><SkeletonCard /><SkeletonCard /></>}</ScreenScroll>;
  }

  const partner = partnerOf(project, me);
  const brand = projectSide(project, me) === 'business';
  const agreement = readAgreements(feed.data.entries ?? [])[0];
  const mine = agreement?.entry.author?.id === me;
  const active = project.status === 'active';
  const fixed = agreementTerms(project);
  const stage_key = flowOf(project).stages[0];
  const my = brand ? project.owner?.name : project.counterparty?.name;

  const choose = (a: AgreementTemplate) => { setTemplate(a); setClauses(a.clauses.map((c) => ({ ...c }))); setProblem(null); };
  const change = (i: number, patch: Partial<Clause>) => setClauses((all) => all.map((c, k) => (k === i ? { ...c, ...patch } : c)));

  async function send() {
    if (!template) return;
    const body = writeAgreement({
      name: template.name, project: project!.title,
      brand: (brand ? my : partner.name) || 'The brand', creator: (brand ? partner.name : my) || 'The creator',
      clauses: [...fixed, ...clauses],
    });
    if (body.length > 4000) return setProblem('This is too long. Make some of the terms shorter.');
    setBusy(true);
    setProblem(null);
    const res = await endpoints.createStageEntry(id, { stage_key, body });
    setBusy(false);
    if (!res.ok) return setProblem(res.error ?? 'Could not send this.');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTemplate(null);
    setWriting(false);
    feed.revalidate();
  }

  function agree() {
    if (!agreement) return;
    askFirst({
      title: 'Agree to this?', body: `${partner.short} sees your name and the time you agreed.`, yes: 'Yes, I agree', no: 'No, go back', art: 'deal',
      onYes: () => startPending({
        projectId: id, words: 'You agreed', view: project!,
        commit: async () => {
          const res = await endpoints.createStageEntry(id, { stage_key, body: agreementYes(agreement.entry.id) });
          if (res.ok) feed.revalidate();
          return res.ok ? null : res.error ?? 'Could not save this.';
        },
      }),
    });
  }

  // ── Write one ──
  if (active && (!agreement || writing)) {
    if (!template) {
      return (
        <ScreenScroll contentContainerStyle={{ gap: t.spacing.lg, paddingTop: t.spacing.sm }}>
          <View style={{ gap: 4 }}>
            <Txt accessibilityRole="header" style={{ fontSize: 27, lineHeight: 32, fontWeight: '600', letterSpacing: -0.7 }}>What are you agreeing on?</Txt>
            <Txt variant="callout" tone="soft">Pick the closest one. You can change every word before you send it.</Txt>
          </View>
          {AGREEMENT_TEMPLATES.map((a) => (
            <PressableScale key={a.key} onPress={() => choose(a)} accessibilityRole="button" accessibilityLabel={`${a.name}. ${a.about}`}>
              <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 13, borderRadius: 26, padding: 16, backgroundColor: t.color.surfaceCard }, tileShadow()]}>
                <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brandSoft }}><FileSignature size={22} strokeWidth={2.1} color={t.color.brand} /></View>
                <View style={{ flex: 1 }}>
                  <Txt variant="title3" style={{ fontWeight: '600' }}>{a.name}</Txt>
                  <Txt variant="footnote" tone="muted">{a.about}</Txt>
                </View>
              </View>
            </PressableScale>
          ))}
          {writing ? <Button label="Keep the current one" variant="ghost" onPress={() => setWriting(false)} /> : null}
        </ScreenScroll>
      );
    }
    return (
      <KeyboardAvoider style={{ backgroundColor: t.color.surfaceCard }}>
        <ScreenScroll contentContainerStyle={{ gap: t.spacing.lg, paddingTop: t.spacing.sm }}>
          <Txt accessibilityRole="header" style={{ fontSize: 27, lineHeight: 32, fontWeight: '600', letterSpacing: -0.7 }}>{template.name}</Txt>
          <View style={{ borderRadius: 24, padding: 16, gap: 12, backgroundColor: t.color.surface }}>
            <Txt variant="footnote" tone="muted">From your project</Txt>
            {fixed.map((c) => <Term key={c.title} {...c} />)}
            <Pressable onPress={() => router.push({ pathname: '/projects/[id]/change-requests', params: { id, propose: '1' } })} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
              <Txt variant="callout" style={{ fontWeight: '600', color: t.color.brand }}>Change the deal</Txt>
            </Pressable>
          </View>
          {clauses.map((c, i) => (
            <View key={i} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Txt variant="callout" style={{ flex: 1, fontWeight: '600' }}>{c.title}</Txt>
                <Pressable onPress={() => setClauses((all) => all.filter((_, k) => k !== i))} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Remove ${c.title}`}><X size={19} color={t.color.contentMuted} /></Pressable>
              </View>
              <Field value={c.body} onChangeText={(body) => change(i, { body })} multiline maxLength={400} accessibilityLabel={c.title} placeholder="Write it in your own words" />
            </View>
          ))}
          <Button label="Add a term" variant="secondary" size="md" icon={<Plus size={18} color={t.color.content} />} onPress={() => setClauses((all) => [...all, { title: 'Also agreed', body: '' }])} />
          <Button label="Pick another template" variant="ghost" size="md" onPress={() => setTemplate(null)} />
          <Txt variant="footnote" tone="muted">This is a record between you and {partner.short}. Influnet is not part of the deal, and this is not legal advice.</Txt>
        </ScreenScroll>
        <StickyFooter>
          {problem ? <Txt variant="footnote" tone="danger" accessibilityLiveRegion="polite">{problem}</Txt> : null}
          <Button label={`Send to ${partner.short}`} variant="brand" loading={busy} onPress={send} />
        </StickyFooter>
      </KeyboardAvoider>
    );
  }

  if (!agreement) return <ScreenScroll><Txt variant="callout" tone="soft">No agreement was made on this project.</Txt></ScreenScroll>;

  // ── Read it ──
  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll refreshing={feed.refreshing} onRefresh={feed.refresh} contentContainerStyle={{ gap: t.spacing.xl, paddingTop: t.spacing.sm }}>
        <View style={[{ borderRadius: 28, padding: 20, gap: 16, backgroundColor: t.color.surfaceCard }, tileShadow()]}>
          <View style={{ gap: 4 }}>
            <Txt accessibilityRole="header" style={{ fontSize: 24, lineHeight: 29, fontWeight: '600', letterSpacing: -0.5 }}>{agreement.name}</Txt>
            <Txt variant="footnote" tone="muted">{agreement.between}</Txt>
          </View>
          {agreement.clauses.map((c, i) => <Term key={i} {...c} />)}
          <View style={{ borderTopWidth: 1, borderTopColor: t.color.hairline, paddingTop: 14, gap: 10 }}>
            <Signed done name={mine ? 'You' : partner.short} note={`Sent ${when(agreement.entry.created_at)}`} />
            <Signed done={!!agreement.yes} name={mine ? partner.short : 'You'} note={agreement.yes ? `Agreed ${when(agreement.yes.created_at)}` : 'Not agreed yet'} />
          </View>
        </View>
        <View style={{ gap: 8 }}>
          <Button label="Share a copy" variant="secondary" size="md" icon={<Share2 size={18} color={t.color.content} />} onPress={() => void Share.share({ message: [agreement.entry.body, '', `Sent by ${agreement.entry.author?.name ?? 'one side'}, ${when(agreement.entry.created_at)}`, agreement.yes ? `Agreed by ${agreement.yes.author?.name ?? 'the other side'}, ${when(agreement.yes.created_at)}` : 'Not agreed yet'].join('\n') })} />
          {active ? <Button label="Write a new one" variant="ghost" size="md" onPress={() => { setTemplate(null); setWriting(true); }} /> : null}
        </View>
      </ScreenScroll>
      {active && !mine && !agreement.yes && !pending ? (
        <StickyFooter><SlideToConfirm label="Slide to agree" onConfirm={agree} /></StickyFooter>
      ) : null}
    </View>
  );
}

function Term({ title, body }: Clause) {
  return (
    <View style={{ gap: 2 }}>
      <Txt variant="callout" style={{ fontWeight: '600' }}>{title}</Txt>
      <Txt variant="callout" tone="soft">{body}</Txt>
    </View>
  );
}

function Signed({ done, name, note }: { done: boolean; name: string; note: string }) {
  const t = useTheme();
  return (
    <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? t.color.brand : t.color.surfaceCard, borderWidth: done ? 0 : 2, borderColor: t.color.hairlineStrong }}>
        {done ? <Check size={16} strokeWidth={3} color={t.color.white} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Txt variant="callout" style={{ fontWeight: '600' }}>{name}</Txt>
        <Txt variant="footnote" tone="muted">{note}</Txt>
      </View>
    </View>
  );
}
