/** The pieces the collab screens share. */
import { useState, type ReactNode, type RefObject } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, ChevronRight, Minus, X } from 'lucide-react-native';
import {
  dayLabel, LATER_REASONS, REEL_CHECK_TEXT, reelIdea, rewardLength, type FirstCollab, type FirstCollabTerms, type LaterReason, type ReelCheck,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import type { CollabAction } from '@/lib/first-collab';
import { Button, Txt, type SheetRef, Sheet } from '@/components/ui';

export function WhiteCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ borderRadius: 24, backgroundColor: t.color.surfaceCard, padding: 18, gap: 12 }, t.shadows.card, style]}>{children}</View>;
}

const ORDER = ['offered', 'accepted', 'planned', 'counting', 'won'];

/** The five steps, with a tick on what is done. */
export function CollabSteps({ c, t: terms }: { c: FirstCollab; t: FirstCollabTerms }) {
  const t = useTheme();
  const at = c.status === 'missed' ? 3 : ORDER.indexOf(c.status);
  const steps = [
    { title: 'Say yes', note: null },
    { title: 'Pick your idea and day', note: c.idea ? `${reelIdea(c.idea)?.title}, ${dayLabel(c.post_on)}` : null },
    { title: 'Post your reel', note: null },
    { title: `Reach ${c.goal_views.toLocaleString('en-IN')} views`, note: c.status === 'counting' || c.status === 'missed' ? `${c.views.toLocaleString('en-IN')} so far` : null },
    { title: `Pro free for ${rewardLength(terms.reward_months)}`, note: null },
  ];
  return (
    <WhiteCard style={{ gap: 0, paddingVertical: 8 }}>
      {steps.map((s, i) => {
        const done = c.status === 'won' || i < at;
        const now = !done && i === at;
        return (
          <View key={s.title} accessible accessibilityLabel={`Step ${i + 1}, ${s.title}. ${done ? 'Done' : now ? 'You are here' : 'Later'}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11 }}>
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
              {k.ok === true ? null : <Txt variant="footnote" tone="muted">{k.ok === null ? 'Our team checks this one.' : text.fix}</Txt>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** "Not now": never a dead end. One tap says why, or asks for a person. */
export function LaterSheet({ sheet, step, help, onDone }: { sheet: RefObject<SheetRef | null>; step: (b: CollabAction) => Promise<boolean>; help: boolean; onDone: () => void }) {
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
    <Sheet ref={sheet} title={saved ? 'It stays open for you' : 'What is holding you back?'} onClose={() => { setSaved(false); setReason(null); if (saved) onDone(); }}>
      {saved ? (
        <>
          <Txt variant="body" tone="soft">{help ? 'We will remind you tomorrow. Want to talk it through with someone from Influnet?' : 'We will remind you tomorrow. Questions? The chat has the answers.'}</Txt>
          {help
            ? <Button variant="brand" label="Have the team contact me" onPress={() => { close(); router.push({ pathname: '/first-collab/help', params: reason ? { reason } : {} }); }} />
            : <Button variant="brand" label="Ask a question" onPress={() => { close(); router.push('/first-collab/chat'); }} />}
          <Button variant="secondary" label="Remind me tomorrow" onPress={close} />
        </>
      ) : (
        <>
          {LATER_REASONS.map((r, i) => (
            <Pressable
              key={r.key}
              disabled={!!reason}
              onPress={() => void pick(r.key)}
              accessibilityRole="button"
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 54, borderTopWidth: i ? 1 : 0, borderTopColor: t.color.hairline, opacity: pressed || (reason && reason !== r.key) ? 0.5 : 1 })}
            >
              <Txt variant="bodyStrong" style={{ flex: 1 }}>{r.label}</Txt>
              <ChevronRight size={18} color={t.color.contentMuted} />
            </Pressable>
          ))}
        </>
      )}
    </Sheet>
  );
}
