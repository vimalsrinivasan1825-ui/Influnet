/**
 * The creator's level on Home and Profile: medal, name, how far to the next one,
 * and their stars. The card opens "Your level"; the star count opens the stars.
 *
 * Draws nothing when the game is off. With no proven account there is no level to
 * show, so it invites them to verify one instead.
 */
import { useRef } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { levelByNumber, levelCount, levelCountUp, levelProgress } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useLevelUp } from '@/lib/level-up';
import { STAR_ART } from '@/lib/level-up-art';
import { PressableScale, Txt, useCountUp } from '@/components/ui';
import { LevelBar } from './level-bar';
import { leaveMedalAt, Medal } from './medal';

export function StarCount({ total, size = 'md' }: { total: number; size?: 'md' | 'lg' }) {
  const shown = useCountUp(total);
  const lg = size === 'lg';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: lg ? 8 : 5 }}>
      <Image source={STAR_ART} contentFit="contain" accessible={false} style={{ width: lg ? 34 : 20, height: lg ? 34 : 20 }} />
      <Txt variant={lg ? 'title1' : 'bodyStrong'} style={{ fontVariant: ['tabular-nums'] }}>
        {shown.toLocaleString('en-IN')}
      </Txt>
    </View>
  );
}

/** `compact` is Home's one-row version: the stars are already in the header there. */
export function LevelCard({ hideInvite, compact }: { hideInvite?: boolean; compact?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const l = useLevelUp((s) => s.levelUp);
  const medal = useRef<View>(null);
  if (!l) return null;

  /** The medal leaves from here and lands on the next screen. */
  const open = () => {
    const go = () => router.push('/level?from=card' as never);
    if (!medal.current) return go();
    medal.current.measureInWindow((x, y, w, h) => {
      leaveMedalAt(w > 0 ? { x: x + w / 2, y: y + h / 2, size: w } : null);
      go();
    });
  };

  const here = levelByNumber(l.level);
  if (!here) {
    if (hideInvite) return null;
    return (
      <PressableScale
        onPress={() => router.push('/social-accounts')}
        accessibilityRole="button"
        accessibilityLabel="Find out your level. Verify an account to get it."
      >
        <View style={[{ borderRadius: t.radii.xl, padding: t.spacing.lg, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
          <Medal level="debut" size={76} locked />
          <View style={{ flex: 1, gap: 3 }}>
            <Txt variant="title2">Find out your level</Txt>
            <Txt variant="footnote" tone="soft">Verify an account and see where you stand. Each one also gives you 10 stars.</Txt>
          </View>
          <ChevronRight size={18} color={t.color.contentMuted} />
        </View>
      </PressableScale>
    );
  }

  const { next, fraction, toGo } = levelProgress(here.level, l.followers);
  const bar = <LevelBar fraction={fraction} colors={[here.tint[1], (next ?? here).tint[1]]} track="rgba(17,17,20,0.08)" height={compact ? 8 : 12} />;
  const ahead = (
    <Txt variant="footnote" tone="soft" numberOfLines={compact ? 1 : undefined} adjustsFontSizeToFit={compact} minimumFontScale={0.8}>
      {next ? (
        <>
          <Txt variant="footnote" style={{ fontWeight: '800' }}>{levelCountUp(toGo)} more</Txt> to {next.name}
        </>
      ) : (
        here.line
      )}
    </Txt>
  );
  return (
    <PressableScale
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={`Level ${here.level}, ${here.name}. ${next ? `${levelCountUp(toGo)} more followers to ${next.name}.` : ''} ${l.stars.total} stars. Open your level.`}
    >
      {compact ? (
        <View style={[{ borderRadius: t.radii.xl, paddingVertical: 10, paddingLeft: 12, paddingRight: 18, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
          <View ref={medal} collapsable={false}><Medal level={here.key} size={72} alive /></View>
          <View style={{ flex: 1, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
              <Txt variant="title2" numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1 }}>{here.name}</Txt>
              <Txt variant="caption" tone="muted">Level {here.level}</Txt>
            </View>
            {bar}
            {ahead}
          </View>
        </View>
      ) : (
      <View style={[{ borderRadius: t.radii.xl, padding: t.spacing.lg, gap: t.spacing.md, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <View ref={medal} collapsable={false} style={{ marginVertical: -4 }}><Medal level={here.key} size={104} alive /></View>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>Level {here.level}</Txt>
              <Pressable
                onPress={() => router.push('/level?show=stars' as never)}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={`${l.stars.total} stars`}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, backgroundColor: t.color.surface, borderRadius: t.radii.pill, paddingLeft: 7, paddingRight: 11, paddingVertical: 4 })}
              >
                <StarCount total={l.stars.total} />
              </Pressable>
            </View>
            <Txt variant="title1" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 24, lineHeight: 28 }}>{here.name}</Txt>
            <Txt variant="footnote" tone="soft">{levelCount(l.followers)} followers</Txt>
          </View>
        </View>
        <View style={{ gap: 8 }}>
          {bar}
          {ahead}
        </View>
      </View>
      )}
    </PressableScale>
  );
}
