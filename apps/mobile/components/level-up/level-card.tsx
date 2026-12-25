/**
 * The creator's level on Home and Profile: medal, name, how far to the next one,
 * and their stars. The card opens "Your level"; the star count opens the stars.
 *
 * Draws nothing when the game is off. With no proven account there is no level to
 * show, so it invites them to verify one instead.
 */
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { levelByNumber, levelCount, levelCountUp, levelProgress } from '@influnet/core';
import { liftShadow, useTheme } from '@/lib/theme';
import { useLevelUp } from '@/lib/level-up';
import { STAR_ART } from '@/lib/level-up-art';
import { PressableScale, Txt, useCountUp } from '@/components/ui';
import { LevelBar } from './level-bar';
import { Medal } from './medal';
import { TintGround } from './tint-ground';

/** '#2F6BE4' → '47,107,228'. */
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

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

export function LevelCard({ hideInvite }: { hideInvite?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const l = useLevelUp((s) => s.levelUp);
  if (!l) return null;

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
  return (
    <PressableScale
      onPress={() => router.push('/level' as never)}
      accessibilityRole="button"
      accessibilityLabel={`Level ${here.level}, ${here.name}. ${next ? `${levelCountUp(toGo)} more followers to ${next.name}.` : ''} ${l.stars.total} stars. Open your level.`}
    >
      {/* Shadow outside, clip inside: one view cannot do both on iOS. */}
      <View style={[{ borderRadius: t.radii.xl, backgroundColor: here.tint[0] }, liftShadow(rgbOf(here.tint[1]), 1.5)]}>
      <View style={{ borderRadius: t.radii.xl, overflow: 'hidden', padding: t.spacing.lg, gap: t.spacing.md }}>
        <TintGround tint={here.tint} glow={{ x: 0.2, y: 0.35 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <Medal level={here.key} size={104} alive style={{ marginVertical: -4 }} />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>Level {here.level}</Txt>
              <Pressable
                onPress={() => router.push('/level?show=stars' as never)}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={`${l.stars.total} stars`}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, backgroundColor: 'rgba(255,255,255,0.85)', borderRadius: t.radii.pill, paddingLeft: 7, paddingRight: 11, paddingVertical: 4 })}
              >
                <StarCount total={l.stars.total} />
              </Pressable>
            </View>
            <Txt variant="title1" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 24, lineHeight: 28 }}>{here.name}</Txt>
            <Txt variant="footnote" tone="soft">{levelCount(l.followers)} followers</Txt>
          </View>
        </View>
        <View style={{ gap: 8 }}>
          <LevelBar fraction={fraction} colors={[here.tint[1], (next ?? here).tint[1]]} track="rgba(17,17,20,0.08)" />
          <Txt variant="footnote" tone="soft">
            {next ? (
              <>
                <Txt variant="footnote" style={{ fontWeight: '800' }}>{levelCountUp(toGo)} more</Txt> to {next.name}
              </>
            ) : (
              here.line
            )}
          </Txt>
        </View>
      </View>
      </View>
    </PressableScale>
  );
}
