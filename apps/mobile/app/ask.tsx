/**
 * Home's search: "What do you want to do?" It opens a section or answers a common
 * question. The questions, the places and the matching are in packages/core
 * (app-help.ts); this only draws them. It never finds people.
 */
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View, type ImageSourcePropType, type TextInput } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowRight, Ban, Bell, BookUser, ChevronRight, CirclePlay, Clapperboard, Crown, FileText, FolderCheck, History,
  IndianRupee, Languages, Mail, MapPin, MessageSquareHeart, Palette, Pencil, Search, Settings, Smartphone, X, type LucideIcon,
} from 'lucide-react-native';
import { useFeatureSeen } from '@/lib/feature-seen';
import { findHelp, HELP_PLACES, HELP_POPULAR, HELP_QUESTIONS, HELP_TOPICS, type HelpPlaceKey, type HelpQuestion, type HelpTopic } from '@influnet/core';
import { useInstagramLocked } from '@/lib/app-cards';
import { STAR_ART } from '@/lib/level-up-art';
import { CARD_ART, HOME_ART } from '@/lib/home-art';
import { HOME_CACHE_KEY, loadHomeData } from '@/lib/home-data';
import type { HomeData } from '@/lib/home-model';
import { useOpenHref } from '@/lib/open-href';
import { designsOpen } from '@/lib/page-designs/store';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { useFetch } from '@/lib/use-fetch';
import { useGround } from '@/components/home-cards';
import { Button, Chip, Field, Screen, Txt } from '@/components/ui';

type Look = { art: ImageSourcePropType } | { icon: LucideIcon };
const art = (a: ImageSourcePropType): Look => ({ art: a });
const icon = (i: LucideIcon): Look => ({ icon: i });

/** A picture for the places people know, a plain mark for the rest. */
const LOOK: Record<HelpPlaceKey, Look> = {
  page: art(CARD_ART.profile), views: art(CARD_ART.views), taps: art(CARD_ART.taps), socials: art(CARD_ART.socials), bioLine: art(CARD_ART.profile), links: art(CARD_ART.taps), instagram: art(CARD_ART.verified),
  how: art(ART.rocket), projects: art(CARD_ART.projects), done: icon(FolderCheck), requests: art(CARD_ART.requests), messages: art(HOME_ART.messages), earned: art(CARD_ART.money),
  campaigns: art(CARD_ART.campaigns), edit: icon(Pencil), price: icon(IndianRupee), work: icon(Clapperboard), place: icon(MapPin),
  languages: icon(Languages), design: icon(Palette), portfolio: art(ART.camera), reminders: art(CARD_ART.calendar), contacts: icon(BookUser),
  level: art(STAR_ART), pro: icon(Crown), notify: icon(Bell), email: icon(Mail), devices: icon(Smartphone), blocked: icon(Ban), activity: icon(History),
  settings: icon(Settings), guides: icon(CirclePlay), support: art(CARD_ART.support), feedback: icon(MessageSquareHeart), legal: icon(FileText),
};
const FIRST: HelpPlaceKey[] = ['how', 'edit', 'page', 'notify', 'support'];
const byKey = (key: string | undefined) => HELP_QUESTIONS.find((q) => q.key === key) ?? null;

function Heading({ children }: { children: string }) {
  return <Txt variant="title3" accessibilityRole="header" style={{ marginTop: 22, marginBottom: 4 }}>{children}</Txt>;
}

function Row({ title, note, look, tint, last, onPress }: { title: string; note?: string; look?: Look; tint?: boolean; last?: boolean; onPress: () => void }) {
  const t = useTheme();
  const pink = useGround('pink');
  const grey = useGround();
  let mark: ReactNode = null;
  if (look && 'art' in look) mark = <Image source={look.art} contentFit="contain" accessible={false} style={{ width: 42, height: 42 }} />;
  else if (look) {
    const Icon = look.icon;
    mark = <View style={[grey, { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }]}><Icon size={20} color={t.color.content} /></View>;
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={note ? `${title}, ${note}` : title}
      style={({ pressed }) => [
        { minHeight: note ? 64 : 54, flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 8, opacity: pressed ? 0.55 : 1 },
        tint ? [pink, { paddingHorizontal: 14, borderRadius: 22, marginTop: 10 }] : { borderBottomWidth: last ? 0 : 1, borderBottomColor: t.color.hairline },
      ]}
    >
      {mark}
      <View style={{ flex: 1 }}>
        <Txt variant="callout" style={{ fontWeight: '600' }}>{title}</Txt>
        {note ? <Txt variant="footnote" tone={tint ? 'soft' : 'muted'} numberOfLines={1}>{note}</Txt> : null}
      </View>
      <ChevronRight size={17} color={t.color.contentMuted} />
    </Pressable>
  );
}

function Answer({ q, onOpen }: { q: HelpQuestion; onOpen: (place: HelpPlaceKey) => void }) {
  const t = useTheme();
  return (
    <View style={[useGround('pink'), { padding: 18, marginTop: 14, gap: 12 }]}>
      <Txt variant="title3" accessibilityRole="header">{q.ask}</Txt>
      {q.steps.map((s, i) => (
        <View key={s} style={{ flexDirection: 'row', gap: 11 }}>
          <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: t.color.brand, alignItems: 'center', justifyContent: 'center' }}>
            <Txt variant="caption" style={{ color: t.color.white, fontWeight: '700' }}>{i + 1}</Txt>
          </View>
          <Txt variant="callout" tone="soft" style={{ flex: 1 }}>{s}</Txt>
        </View>
      ))}
      <Button variant="brand" label={`Open ${HELP_PLACES[q.to].title.replace(/^(Your|What) /, (w) => w.toLowerCase())}`} icon={<ArrowRight size={17} color={t.color.white} />} onPress={() => onOpen(q.to)} style={{ marginTop: 4 }} />
    </View>
  );
}

export default function AskScreen() {
  useFeatureSeen('search');
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const openHref = useOpenHref();
  const locked = useInstagramLocked();
  // The same question Home asks, so this is already in the cache.
  const { data } = useFetch<HomeData>(loadHomeData, { cacheKey: HOME_CACHE_KEY });
  // A card on Home can open straight onto one answer.
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [picked, setPicked] = useState<HelpQuestion | null>(() => byKey(q));
  const [text, setText] = useState(picked?.ask ?? '');
  const [topic, setTopic] = useState<HelpTopic>('Getting paid');
  const [opened] = useState(picked === null);
  const input = useRef<TextInput>(null);
  const page = useRef<ScrollView>(null);
  const top = () => page.current?.scrollTo({ y: 0, animated: false });

  const open = (key: HelpPlaceKey) => openHref((key === 'design' && !designsOpen() ? '/profile-design' : HELP_PLACES[key].href) as Href);
  const pick = (question: HelpQuestion) => {
    input.current?.blur();
    setPicked(question);
    setText(question.ask);
    top();
  };
  const type = (value: string) => {
    setPicked(null);
    setText(value);
    top();
  };

  const result = picked ? null : findHelp(text);
  const places = (keys: readonly HelpPlaceKey[]) => keys.map((k, i) => <Row key={k} title={HELP_PLACES[k].title} note={HELP_PLACES[k].where} look={LOOK[k]} last={i === keys.length - 1} onPress={() => open(k)} />);
  const questions = (list: HelpQuestion[]) => list.map((x, i) => <Row key={x.key} title={x.ask} last={i === list.length - 1} onPress={() => pick(x)} />);
  const support = (
    <>
      <Heading>Still stuck?</Heading>
      <Row title={HELP_PLACES.support.title} note="Chat with our team" look={LOOK.support} last onPress={() => open('support')} />
    </>
  );

  let body: ReactNode;
  if (picked) {
    body = (
      <>
        <Answer q={picked} onOpen={open} />
        <Heading>More questions</Heading>
        {questions(HELP_QUESTIONS.filter((x) => x.topic === picked.topic && x !== picked).slice(0, 5))}
        {picked.to === 'support' ? null : support}
      </>
    );
  } else if (!result) {
    const home = data?.home;
    const mine = (home?.ongoing ?? []).filter((p) => (p.turn ?? 'you') === 'you');
    const requests = home?.counts?.pending_requests ?? 0;
    const proposals = home?.counts?.awaiting_me ?? 0;
    const now = [
      locked ? { key: 'verify', title: 'Verify your Instagram', note: 'So brands can find you', look: art(CARD_ART.verified), href: '/verification' } : null,
      proposals ? { key: 'proposals', title: proposals === 1 ? 'You have a proposal' : `You have ${proposals} proposals`, note: 'Accept the terms or send changes', look: art(HOME_ART.proposal), href: '/messages?show=requests' } : null,
      requests ? { key: 'requests', title: requests === 1 ? '1 brand is waiting' : `${requests} brands are waiting`, note: 'Answer their request', look: art(CARD_ART.requests), href: '/requests' } : null,
      mine[0] ? { key: 'project', title: mine[0].next_action, note: [mine[0].title, mine[0].partner].filter(Boolean).join(', '), look: art(CARD_ART.projects), href: `/projects/${mine[0].id}` } : null,
    ].filter((n) => n !== null).slice(0, 3);
    body = (
      <>
        {now.length ? (
          <>
            <Heading>For you now</Heading>
            {now.map((n) => <Row key={n.key} tint title={n.title} note={n.note} look={n.look} onPress={() => openHref(n.href as Href)} />)}
          </>
        ) : null}
        <Heading>What do you need help with?</Heading>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -t.spacing.screen, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: t.spacing.screen, paddingVertical: 8 }}>
          {HELP_TOPICS.map((x) => <Chip key={x} label={x} selected={x === topic} onPress={() => setTopic(x)} />)}
        </ScrollView>
        {questions(HELP_QUESTIONS.filter((x) => x.topic === topic))}
        <Heading>Go to</Heading>
        {places(FIRST)}
      </>
    );
  } else if (!result.answer && !result.questions.length && !result.places.length) {
    body = (
      <>
        <View style={{ alignItems: 'center', gap: 5, paddingTop: 22 }}>
          <Image source={CARD_ART.support} contentFit="contain" accessible={false} style={{ width: 116, height: 116 }} />
          <Txt variant="title3" center>{`Nothing found for “${text.trim()}”`}</Txt>
          <Txt variant="footnote" tone="muted" center>Try other words, or ask our team.</Txt>
          <Button variant="brand" label="Chat with our team" onPress={() => open('support')} style={{ alignSelf: 'stretch', marginTop: 12 }} />
        </View>
        <Heading>People often ask</Heading>
        {questions(HELP_POPULAR.map(byKey).filter((x) => x !== null))}
      </>
    );
  } else {
    body = (
      <>
        {result.answer ? <Answer q={result.answer} onOpen={open} /> : null}
        {result.answer || !result.questions.length ? null : <><Heading>Questions</Heading>{questions(result.questions)}</>}
        {result.places.length ? <><Heading>Go to</Heading>{places(result.places)}</> : null}
        {result.answer && result.questions.length ? <><Heading>More questions</Heading>{questions(result.questions)}</> : null}
        {result.places.includes('support') || result.answer?.to === 'support' ? null : support}
      </>
    );
  }

  return (
    <Screen style={{ backgroundColor: t.color.surfaceCard }}>
      <View style={{ paddingTop: 10, paddingBottom: 6 }}>
        <Field
          inputRef={input}
          autoFocus={opened}
          value={text}
          onChangeText={type}
          placeholder="Try: change my price"
          accessibilityLabel="What do you want to do?"
          autoCorrect={false}
          maxLength={60}
          returnKeyType="search"
          left={<Search size={18} color={t.color.contentMuted} />}
          right={text ? (
            <Pressable onPress={() => { type(''); input.current?.focus(); }} hitSlop={14} accessibilityRole="button" accessibilityLabel="Clear">
              <X size={17} color={t.color.contentMuted} />
            </Pressable>
          ) : null}
        />
      </View>
      <ScrollView ref={page} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 28 }}>
        {body}
      </ScrollView>
    </Screen>
  );
}
