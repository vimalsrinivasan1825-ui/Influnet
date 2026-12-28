/**
 * The top of a details page: a large 3D scene on its own coloured ground, then
 * the one figure the page is about. Same shape as the top of "Your level".
 */
import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { HOME_SCENE, SCENE_TINT } from '@/lib/home-art';
import { useTheme } from '@/lib/theme';
import { TintGround } from '@/components/level-up/tint-ground';
import { Txt, useCountUp } from '@/components/ui';

/** Grows into place, then drifts up and down. Nothing bounces. */
export function FloatingScene({ scene, size }: { scene: keyof typeof HOME_SCENE; size: number }) {
  const still = useReducedMotion();
  const grown = useSharedValue(still ? 1 : 0);
  const drift = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    const soft = { duration: 2400, easing: Easing.inOut(Easing.sin) };
    grown.value = withTiming(1, { duration: 700, easing: Easing.bezier(0.22, 1, 0.36, 1) });
    drift.value = withRepeat(withSequence(withTiming(1, soft), withTiming(-1, soft)), -1, true);
    return () => {
      cancelAnimation(grown);
      cancelAnimation(drift);
    };
  }, [still, grown, drift]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, grown.value * 2),
    transform: [{ translateY: drift.value * size * 0.02 }, { scale: 0.72 + 0.28 * grown.value }, { rotate: `${drift.value * 1.2}deg` }],
  }));
  return (
    <Animated.View style={style}>
      <Image source={HOME_SCENE[scene]} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
    </Animated.View>
  );
}

export function InsightHero({ scene, top, label, value, format, title, note, children }: {
  scene: 'money' | 'profile' | 'visitors';
  /** Space above the picture, clear of the round buttons. */
  top: number;
  label: string;
  value: number;
  format: (n: number) => string;
  /** Words instead of the figure, when there is nothing to count yet. */
  title?: string;
  note?: string;
  children?: ReactNode;
}) {
  const t = useTheme();
  const shown = useCountUp(value, 900);
  return (
    <View style={{ paddingTop: top, paddingBottom: 46, paddingHorizontal: t.spacing.xl, alignItems: 'center' }}>
      <TintGround tint={SCENE_TINT[scene]} curve={30} glow={{ x: 0.5, y: 0.42 }} />
      <FloatingScene scene={scene} size={224} />
      <Txt variant="callout" tone="soft" center style={{ marginTop: 10, fontWeight: '500' }}>{label}</Txt>
      {title ? (
        <Txt variant="display" center accessibilityRole="header">{title}</Txt>
      ) : (
        <Txt
          accessibilityRole="header"
          accessibilityLabel={`${label}: ${format(value)}`}
          center
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.55}
          style={{ fontSize: 48, lineHeight: 56, fontWeight: '600', letterSpacing: -1.2, fontVariant: ['tabular-nums'] }}
        >
          {format(shown)}
        </Txt>
      )}
      {note ? <Txt variant="body" tone="soft" center>{note}</Txt> : null}
      {children}
    </View>
  );
}
