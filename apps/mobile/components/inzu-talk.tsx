/**
 * Inzu in the middle of the screen: he drops in, lands with weight and says one thing. For
 * the moments a screen opens. A tap anywhere, "Later" or Back sends him away.
 *
 * Fills its parent, so render it last, at the root.
 */
import { useEffect, useMemo, useState } from 'react';
import { Animated, BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Reanimated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { InzuTalkCard } from '@/lib/inzu';
import { useTheme } from '@/lib/theme';
import { fall, FALL, RESTED, TOUCH, useMoment, useRise } from '@/components/landing';
import { InzuPicture, InzuShadow, onTouch, useHop } from '@/components/inzu';
import { Button } from '@/components/ui/button';
import { Txt } from '@/components/ui/text';

export function InzuTalk({ card, onClose }: { card: InzuTalkCard; onClose: () => void }) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const [ready, setReady] = useState(false);
  const size = Math.round(Math.min(270, height * 0.32));
  const { clock } = useMoment({ length: RESTED + 500, still, ready, beats: [[FALL, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)]] });
  const drop = useMemo(() => fall(clock, size, height * 0.62), [clock, size, height]);
  const words = useRise(clock, TOUCH, 14, 0.7);
  const buttons = useRise(clock, TOUCH + 160, 30);
  const hop = useHop(size, still);
  const dark = t.scheme === 'dark';

  useEffect(() => {
    // The picture is on the phone, but never wait on it for long.
    const timer = setTimeout(() => setReady(true), 500);
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [onClose]);

  return (
    <Reanimated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(180)} style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: dark ? 'rgba(24,8,17,0.93)' : 'rgba(255,238,246,0.94)' }]} />
      <View pointerEvents="box-none" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 70 }}>
        <Animated.View pointerEvents="none" style={[{ marginBottom: 20 }, words]}><TalkBubble say={card.say} more={card.more} /></Animated.View>
        <Pressable {...onTouch(hop.jump)} accessible={false} style={{ width: size, height: size }}>
          <Animated.View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 0, opacity: drop.near, transform: [{ scaleX: Animated.multiply(drop.near, hop.near) }] }}>
            <InzuShadow size={size} />
          </Animated.View>
          <Animated.View style={{ transform: [{ translateY: drop.y }, { rotate: drop.tilt }, { scaleX: drop.scaleX }, { scaleY: drop.scaleY }] }}>
            <Animated.View style={{ transformOrigin: '50% 100%', transform: [{ translateY: hop.y }, { scaleY: hop.tall }] }}>
              <InzuPicture mood={card.mood} size={size} onLoad={() => setReady(true)} />
            </Animated.View>
          </Animated.View>
        </Pressable>
      </View>
      <TalkButtons card={card} onClose={onClose} style={buttons} />
    </Reanimated.View>
  );
}

export function TalkBubble({ say, more }: Pick<InzuTalkCard, 'say' | 'more'>) {
  const t = useTheme();
  const paper = t.scheme === 'dark' ? '#3A1A2C' : '#FFFFFF';
  return (
    <View style={{ maxWidth: 318, borderRadius: 28, paddingHorizontal: 24, paddingVertical: 17, backgroundColor: paper, boxShadow: '0 14px 40px -12px rgba(90,10,48,0.35)' }}>
      <Txt center accessibilityRole="header" style={{ fontSize: 25, lineHeight: 30, fontWeight: '800', letterSpacing: -0.7, color: t.color.content }}>{say}</Txt>
      {more ? <Txt center numberOfLines={2} style={{ marginTop: 4, fontSize: 15.5, lineHeight: 21, color: t.color.contentSoft }}>{more}</Txt> : null}
      <View style={{ position: 'absolute', bottom: -7, left: '50%', marginLeft: 16, width: 17, height: 17, borderRadius: 4, backgroundColor: paper, transform: [{ rotate: '45deg' }] }} />
    </View>
  );
}

export function TalkButtons({ card, onClose, style }: { card: InzuTalkCard; onClose: () => void; style: ReturnType<typeof useRise> }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
      <Animated.View style={[{ position: 'absolute', left: 20, right: 20, bottom: insets.bottom + 18, gap: 8 }, style]}>
        {card.options.map((o, i) => (
          <Button
            key={o.label}
            label={o.label}
            variant={i ? 'secondary' : 'brand'}
            onPress={() => {
              onClose();
              o.onPress();
            }}
          />
        ))}
        {card.later ? (
          <Pressable onPress={onClose} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Txt style={{ fontSize: 15.5, fontWeight: '600', color: t.color.contentSoft }}>{card.later}</Txt>
          </Pressable>
        ) : null}
      </Animated.View>
  );
}
