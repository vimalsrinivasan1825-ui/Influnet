/**
 * The two things that stand between a decision and the server, over every screen:
 * the "are you sure?" card, and the bar that counts five seconds with an Undo.
 * What they hold comes from lib/pending-act.ts.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import Svg, { Circle } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';
import { MOMENT_ART } from '@/lib/project-view';
import { UNDO_MS, closeAsk, undoPending, usePendingAct } from '@/lib/pending-act';
import { Button, Txt } from '@/components/ui';

const Ring = Animated.createAnimatedComponent(Circle);
const R = 13;
const ROUND = 2 * Math.PI * R;

export function UndoHost() {
  const now = usePendingAct((s) => s.now);
  return (
    <>
      <AskCard />
      {now?.phase === 'waiting' ? <UndoBar key={now.key} words={now.words} /> : null}
    </>
  );
}

function AskCard() {
  const t = useTheme();
  const ask = usePendingAct((s) => s.ask);
  // The words stay while the card fades away.
  const last = useRef(ask);
  if (ask) last.current = ask;
  const a = ask ?? last.current;
  return (
    <Modal visible={!!ask} transparent animationType="fade" statusBarTranslucent onRequestClose={closeAsk}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
        <Pressable onPress={closeAsk} accessibilityLabel="Close" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(17,17,20,0.5)' }} />
        {a ? (
          <View accessibilityViewIsModal style={{ width: '100%', maxWidth: 400, alignSelf: 'center', borderRadius: 32, padding: 24, gap: 18, backgroundColor: t.color.surfaceCard }}>
            {a.art ? <Image source={MOMENT_ART[a.art]} contentFit="contain" accessible={false} style={{ width: 116, height: 116, alignSelf: 'center', marginBottom: -6 }} /> : null}
            <View style={{ gap: 6 }}>
              <Txt accessibilityRole="header" style={{ fontSize: 22, lineHeight: 27, fontWeight: '600', letterSpacing: -0.4, textAlign: 'center' }}>{a.title}</Txt>
              <Txt variant="callout" tone="soft" style={{ textAlign: 'center' }}>{a.body}</Txt>
            </View>
            <View style={{ gap: 8 }}>
              <Button label={a.yes} variant="brand" onPress={() => { closeAsk(); a.onYes(); }} />
              <Button label={a.no} variant="ghost" size="md" onPress={closeAsk} />
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

function UndoBar({ words }: { words: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const gone = useRef(new Animated.Value(0)).current;
  const rise = useRef(new Animated.Value(0)).current;
  const [left, setLeft] = useState(UNDO_MS / 1000);

  useEffect(() => {
    Animated.timing(rise, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    // A stroke cannot run on the native side; the bar holds nothing else that moves.
    const run = Animated.timing(gone, { toValue: 1, duration: UNDO_MS, easing: Easing.linear, useNativeDriver: false });
    run.start();
    const end = Date.now() + UNDO_MS;
    const tick = setInterval(() => setLeft(Math.max(1, Math.ceil((end - Date.now()) / 1000))), 200);
    return () => { run.stop(); clearInterval(tick); };
  }, [gone, rise]);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 84, alignItems: 'center', opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] }}
    >
      <View accessibilityLiveRegion="polite" style={{ width: '100%', maxWidth: 460, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, borderRadius: 30, paddingLeft: 14, paddingRight: 8, backgroundColor: t.color.content, boxShadow: '0px 12px 32px rgba(17,17,20,0.3)' }}>
        <View style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={32} height={32} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
            <Circle cx={16} cy={16} r={R} stroke="rgba(255,255,255,0.22)" strokeWidth={3} fill="none" />
            <Ring cx={16} cy={16} r={R} stroke={t.color.white} strokeWidth={3} strokeLinecap="round" fill="none" strokeDasharray={`${ROUND} ${ROUND}`} strokeDashoffset={gone.interpolate({ inputRange: [0, 1], outputRange: [0, ROUND] })} />
          </Svg>
          <Txt variant="footnote" style={{ color: t.color.white, fontWeight: '600' }}>{left}</Txt>
        </View>
        <Txt variant="callout" numberOfLines={2} style={{ flex: 1, color: t.color.white, fontWeight: '600' }}>{words}</Txt>
        <Pressable
          onPress={() => { void Haptics.selectionAsync(); undoPending(); }}
          accessibilityRole="button"
          accessibilityLabel={`Undo. ${words}`}
          style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 22, backgroundColor: t.color.white, opacity: pressed ? 0.8 : 1 })}
        >
          <Txt variant="callout" style={{ color: t.color.content, fontWeight: '600' }}>Undo</Txt>
        </Pressable>
      </View>
    </Animated.View>
  );
}
