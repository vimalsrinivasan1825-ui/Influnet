/**
 * After something was filled in: what it was, the stars it paid, and where to go. For a
 * city it is that city's own card, with its landmark and a line about it.
 */
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { ArrowRight } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import { STAR_ART } from '@/lib/level-up-art';
import { useTheme } from '@/lib/theme';
import { MedalPopup } from '@/components/level-up/medal-popup';
import { PaperBurst, Rays } from '@/components/level-up/rays';
import { Button, Txt, useCountUp } from '@/components/ui';

export interface Reward { title: string; quote?: string; caption?: string; art: ImageSourcePropType; stars: number }

function Rise({ children }: { children: ReactNode }) {
  const still = useReducedMotion();
  const v = useSharedValue(still ? 1 : 0);
  useEffect(() => { if (!still) v.value = withDelay(320, withSpring(1, { damping: 13, stiffness: 130 })); }, [still, v]);
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, v.value * 2), transform: [{ translateY: (1 - v.value) * 70 }, { scale: 0.6 + v.value * 0.4 }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

export function RewardPopup({ reward, next, onNext, onHome }: { reward: Reward; next: string | null; onNext: () => void; onHome: () => void }) {
  const t = useTheme();
  /** A short phone has no room above the card for the full picture. */
  const fit = Math.min(1, useWindowDimensions().height / 740);
  const stars = useCountUp(reward.stars, 900);
  useEffect(() => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }, []);
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 40 }]}>
      <MedalPopup
        onClose={onHome}
        ground={<View style={[StyleSheet.absoluteFill, { backgroundColor: '#FFF4D6' }]} />}
        medal={
          <View pointerEvents="none" style={{ width: 230 * fit, height: 190 * fit, marginTop: -30 * fit, alignItems: 'center', justifyContent: 'center' }}>
            <Rays size={330} color="#F5B544" />
            <Rise><Image source={reward.art} contentFit="contain" accessible={false} style={{ width: 226 * fit, height: 206 * fit }} /></Rise>
          </View>
        }
        head={
          <View style={{ alignItems: 'center', gap: 8, paddingTop: 10 }}>
            <Txt variant="title1" center accessibilityRole="header">{reward.title}</Txt>
            {reward.quote ? <Txt variant="body" tone="soft" center>“{reward.quote}”</Txt> : null}
            {reward.caption ? <Txt variant="caption" tone="muted" center>{reward.caption}</Txt> : null}
          </View>
        }
      >
        {reward.stars > 0 ? (
          <View accessible accessibilityLabel={`You got ${reward.stars} stars`} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <Image source={STAR_ART} contentFit="contain" accessible={false} style={{ width: 54, height: 54 }} />
            <Txt style={{ fontSize: 40, lineHeight: 50, fontWeight: '700', fontVariant: ['tabular-nums'] }}>+{stars}</Txt>
            <Txt variant="title2" tone="soft">stars</Txt>
          </View>
        ) : null}
        <View style={{ gap: 8 }}>
          <Button variant="brand" label="Go to dashboard" onPress={onHome} />
          {next ? <Button variant="ghost" label={next} icon={<ArrowRight size={17} color={t.color.content} />} iconPosition="right" onPress={onNext} /> : null}
        </View>
      </MedalPopup>
      <PaperBurst colors={['#F5B544', '#E5327D', '#16b3a4', '#6f7bff', '#F0C541']} top={260} />
    </View>
  );
}
