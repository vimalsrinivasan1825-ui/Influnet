/** The pieces the collab screens share. */
import { useState, type ReactNode, type RefObject } from 'react';
import { Pressable, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Check, ChevronRight, Minus, ShieldCheck, X } from 'lucide-react-native';
import {
  collabSay, dayLabel, LATER_KEYS, REEL_CHECK_TEXT, reelIdeaTitle, type FirstCollab, type FirstCollabTerms, type LaterReason, type ReelCheck,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useCollabPreview, type CollabAction } from '@/lib/first-collab';
import { useSession } from '@/lib/session';
import { HIDE_PRO_PURCHASE } from '@/lib/use-upgrade';
import { ART } from '@/lib/topic-art';
import { Avatar, Button, Txt, type SheetRef, Sheet } from '@/components/ui';

const LOGO = require('@/assets/icon.png');

export function WhiteCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ borderRadius: 24, backgroundColor: t.color.surfaceCard, padding: 18, gap: 12 }, t.shadows.card, style]}>{children}</View>;
}

/** The step's picture, with the two sides of the collab under it: Influnet and them. */
export function CollabHero({ art }: { art: ImageSourcePropType }) {
  const t = useTheme();
  const preview = useCollabPreview();
  const own = useSession((s) => s.profile);
  const me = preview ? { name: preview.name, avatar_url: null } : own;
  const ring = { width: 56, height: 56, borderRadius: 28, borderWidth: 3, borderColor: t.color.surfaceCard, overflow: 'hidden' as const, backgroundColor: t.color.surfaceCard };
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center' }}>
      <Image source={art} contentFit="contain" accessible={false} style={{ width: 172, height: 172, marginBottom: 34 }} />
      <View accessible accessibilityLabel="Influnet and you" style={[{ position: 'absolute', bottom: 0, flexDirection: 'row', borderRadius: 31 }, t.shadows.card]}>
        <View style={ring}><Image source={LOGO} accessible={false} style={{ width: 50, height: 50 }} /></View>
        <View style={[ring, { marginLeft: -14 }]}><Avatar uri={me?.avatar_url} name={me?.name ?? 'You'} size={50} /></View>
      </View>
    </View>
  );
}

/** What finishing gives them, next to what Pro costs without it. */
export function RewardCard({ c, terms }: { c: FirstCollab; terms: FirstCollabTerms }) {
  const t = useTheme();
  // The store apps say no price for Pro anywhere: the stores do not allow it.
  const price = HIDE_PRO_PURCHASE ? '' : collabSay(terms, 'reward_price', c);
  return (
    <View style={{ borderRadius: 24, padding: 18, gap: 8, backgroundColor: t.color.brandSoft, borderWidth: 1, borderColor: t.color.brandRing, overflow: 'hidden' }}>
      <Image source={ART.trophy} contentFit="contain" accessible={false} style={{ position: 'absolute', right: -6, bottom: -10, width: 104, height: 104 }} />
      <Txt variant="footnote" style={{ fontWeight: '700', color: t.color.brandStrong }}>{collabSay(terms, 'reward_label', c)}</Txt>
      <View style={{ paddingRight: 84, gap: 4 }}>
        {price ? <Txt variant="callout" tone="soft" accessibilityLabel={`Normally ${price}`} style={{ textDecorationLine: 'line-through' }}>{price}</Txt> : null}
        <Txt variant="title2">{collabSay(terms, 'reward_title', c)}</Txt>
        <Txt variant="footnote" tone="soft">{collabSay(terms, c.status === 'offered' ? 'reward_body' : 'reward_started', c)}</Txt>
      </View>
    </View>
  );
}

/** The one rule: the reel stays up. Said before they start and for as long as Pro runs. */
export function KeepCard({ c, terms }: { c: FirstCollab; terms: FirstCollabTerms }) {
  const t = useTheme();
  return (
    <WhiteCard style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brandSoft }}>
        <ShieldCheck size={22} color={t.color.brandStrong} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="title3">{collabSay(terms, 'keep_title', c)}</Txt>
        <Txt variant="footnote" tone="soft">{collabSay(terms, 'keep_body', c)}</Txt>
      </View>
    </WhiteCard>
  );
}

const ORDER = ['offered', 'accepted', 'planned', 'counting', 'won'];

/** The five steps, with a tick on what is done. */
export function CollabSteps({ c, t: terms }: { c: FirstCollab; t: FirstCollabTerms }) {
  const t = useTheme();
  // The reel is step 3 until it is right: then Pro is done, and the goal is what is left.
  const at = c.status === 'missed' || c.status === 'counting' ? 2 : c.status === 'won' ? 4 : ORDER.indexOf(c.status);
  const steps = [
    { title: collabSay(terms, 'step_yes', c), note: null },
    { title: collabSay(terms, 'step_plan', c), note: c.idea ? `${reelIdeaTitle(c.idea, terms)}, ${dayLabel(c.post_on)}` : null },
    { title: collabSay(terms, 'step_post', c), note: null },
    { title: collabSay(terms, 'step_reward', c), note: null },
    { title: collabSay(terms, 'step_views', c), note: c.views > 0 ? `${c.views.toLocaleString('en-IN')} so far` : 'A challenge, if you like' },
  ];
  return (
    <WhiteCard style={{ gap: 0, paddingVertical: 8 }}>
      {steps.map((s, i) => {
        const done = i === 4 ? !!c.goal_reached_at : i < at;
        const now = !done && i === at;
        return (
          <View key={i} accessible accessibilityLabel={`Step ${i + 1}, ${s.title}. ${done ? 'Done' : now ? 'You are here' : 'Later'}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11 }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? t.color.ok : now ? t.color.brand : t.color.surfaceMuted }}>
              {done ? <Check size={16} color={t.color.white} strokeWidth={3} /> : <Txt variant="footnote" style={{ fontWeight: '800', color: now ? t.color.white : t.color.contentMuted }}>{i + 1}</Txt>}
            </View>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong" tone={done || now ? 'default' : 'muted'}>{s.title}</Txt>
              {s.note ? <Txt variant="footnote" tone="muted" numberOfLines={2}>{s.note}</Txt> : null}
            </View>
          </View>
        );
      })}
    </WhiteCard>
  );
}

/** What was found on the reel, with how to fix what was not. */
export function ReelChecks({ checks }: { checks: ReelCheck[] }) {
  const t = useTheme();
  return (
    <View style={{ gap: 12 }}>
      {checks.map((k) => {
        const text = REEL_CHECK_TEXT[k.key];
        const color = k.ok === null ? t.color.contentMuted : k.ok ? t.color.ok : t.color.danger;
        const Icon = k.ok === null ? Minus : k.ok ? Check : X;
        return (
          <View key={k.key} style={{ flexDirection: 'row', gap: 12 }}>
            <Icon size={20} color={color} strokeWidth={2.6} />
            <View style={{ flex: 1 }}>
              <Txt variant="callout">{k.ok === null ? text.name : k.ok ? text.good : text.bad}</Txt>
              {k.ok === true ? null : <Txt variant="footnote" tone="muted">{k.ok === null ? 'We are still looking at this one.' : text.fix}</Txt>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** "Not now": never a dead end. One tap says why, and the chat has the answers. */
export function LaterSheet({ sheet, terms, step, onDone }: { sheet: RefObject<SheetRef | null>; terms: FirstCollabTerms; step: (b: CollabAction) => Promise<boolean>; onDone: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const [reason, setReason] = useState<LaterReason | null>(null);
  const [saved, setSaved] = useState(false);
  const pick = async (key: LaterReason) => {
    setReason(key);
    if (await step({ action: 'later', reason: key })) setSaved(true);
  };
  const close = () => sheet.current?.close();
  return (
    <Sheet ref={sheet} title={collabSay(terms, saved ? 'later_saved' : 'later_title')} onClose={() => { setSaved(false); setReason(null); if (saved) onDone(); }}>
      {saved ? (
        <>
          <Txt variant="body" tone="soft">{collabSay(terms, 'later_saved_body')}</Txt>
          <Button variant="brand" label="Ask a question" onPress={() => { close(); router.push('/first-collab/chat'); }} />
          <Button variant="secondary" label="Remind me tomorrow" onPress={close} />
        </>
      ) : (
        <>
          {LATER_KEYS.map((key, i) => (
            <Pressable
              key={key}
              disabled={!!reason}
              onPress={() => void pick(key)}
              accessibilityRole="button"
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 54, borderTopWidth: i ? 1 : 0, borderTopColor: t.color.hairline, opacity: pressed || (reason && reason !== key) ? 0.5 : 1 })}
            >
              <Txt variant="bodyStrong" style={{ flex: 1 }}>{collabSay(terms, `later_${key}`)}</Txt>
              <ChevronRight size={18} color={t.color.contentMuted} />
            </Pressable>
          ))}
        </>
      )}
    </Sheet>
  );
}
