/**
 * Inzu, the Influnet mascot: a pink starfish in a cap and sunglasses (docs/design/inzu).
 *
 * One still picture per feeling. What makes him real is how the picture comes and goes: he
 * hops in from the edge, squashes as he lands, and his shadow shrinks while he is off the
 * ground. He stands on something (a button, the tab bar), never in the air.
 *
 * `InzuLife` is him at the side of a screen. With a cue he comes in, says one line and
 * leaves. Left alone he sneaks back for a look, goes, sneaks in on the other side, and in
 * the end sits down and sleeps until the screen is touched.
 *
 * React Native's own Animated with the native driver, for the reason in landing.tsx. Only
 * `transform` and `opacity` move, and nothing runs while he is away or asleep.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';
import { onInzuTouched, type InzuCue, type InzuMood, type InzuOption } from '@/lib/inzu';
import { Txt } from '@/components/ui/text';

export const INZU: Record<InzuMood, number> = {
  hello: require('@/assets/inzu/hello.webp'),
  chat: require('@/assets/inzu/chat.webp'),
  point: require('@/assets/inzu/point.webp'),
  proud: require('@/assets/inzu/proud.webp'),
  cheer: require('@/assets/inzu/cheer.webp'),
  oops: require('@/assets/inzu/oops.webp'),
  /** Hands over his glasses: he does not look while a password is typed. */
  peek: require('@/assets/inzu/peek.webp'),
  mail: require('@/assets/inzu/mail.webp'),
  megaphone: require('@/assets/inzu/megaphone.webp'),
  sneak: require('@/assets/inzu/sneak.webp'),
  sleep: require('@/assets/inzu/sleep.webp'),
};
const SHADOW = require('@/assets/inzu/shadow.webp');
const NATIVE = Platform.OS !== 'web';

/** The pool of shadow he stands in: `size` is his height. Its middle is the ground. */
export function InzuShadow({ size }: { size: number }) {
  const w = size * 0.98;
  const h = w * 0.15 + 4;
  return <Image source={SHADOW} contentFit="fill" accessible={false} style={{ position: 'absolute', left: (size - w) / 2, bottom: -h / 2 + size * 0.02, width: w, height: h }} />;
}

export const InzuPicture = ({ mood, size, flip, onLoad }: { mood: InzuMood; size: number; flip?: boolean; onLoad?: () => void }) => (
  <Image source={INZU[mood]} contentFit="contain" accessible={false} onLoad={onLoad} style={{ width: size, height: size, transform: [{ scaleX: flip ? -1 : 1 }] }} />
);

type Side = 'left' | 'right';
interface Scene {
  mood: InzuMood;
  side: Side;
  say?: string;
  options?: InzuOption[];
}

const IN_MS = 640;
const OUT_MS = 420;
/** Left alone this long and he comes for a look, this often, then sleeps. */
const REST = [5500, 6500, 7000];
const PEEK_MS = 2800;
const TALK_MS = 3000;
const ASK_MS = 9000;

/** From the edge in two hops: 0 is outside, 1 is standing. */
const HOPS = [0, 0.24, 0.46, 0.66, 0.86, 1];

export function InzuLife({ cue, help, bottom = 0, size = 112, away = false, roam = true }: {
  cue: InzuCue | null;
  /** Offered once when someone has stopped on this screen. */
  help?: InzuCue | null;
  /** The ground he stands on, from the bottom of the parent. */
  bottom?: number;
  size?: number;
  /** Something else has the screen. He leaves, and starts over when it is free. */
  away?: boolean;
  /** Off where there is no room: he only comes when he has something to say. */
  roam?: boolean;
}) {
  const still = useReducedMotion();
  const [scene, setScene] = useState<Scene | null>(null);
  const [talking, setTalking] = useState(false);
  const place = useRef(new Animated.Value(0)).current;
  const hop = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const now = useRef<Scene | null>(null);
  /** Each line once: coming back to a step does not say it again. */
  const said = useRef(new Set<string>()).current;
  const lastKey = useRef<string | null>(null);
  const helped = useRef(false);
  const last = useRef({ cue, help, away, roam, still });
  last.current = { cue, help, away, roam, still };

  // Every step of his day goes through here, so there is only ever one next step.
  const day = useMemo(() => {
    const later = (f: () => void, ms: number) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(f, ms);
    };
    const move = (to: 0 | 1, then?: () => void) => {
      place.stopAnimation();
      const ms = last.current.still ? 160 : to ? IN_MS : OUT_MS;
      Animated.timing(place, { toValue: to, duration: ms, easing: to ? Easing.out(Easing.quad) : Easing.in(Easing.quad), useNativeDriver: NATIVE }).start(({ finished }) => finished && then?.());
    };
    const put = (s: Scene | null) => {
      now.current = s;
      setScene(s);
    };
    const come = (s: Scene, stay: number | null, then: () => void) => {
      const enter = () => {
        place.setValue(0);
        put(s);
        setTalking(false);
        move(1, () => {
          setTalking(!!s.say);
          if (stay != null) later(() => leave(then), stay);
        });
      };
      clearTimeout(timer.current);
      if (now.current) leave(enter);
      else enter();
    };
    const leave = (then?: () => void) => {
      clearTimeout(timer.current);
      setTalking(false);
      if (!now.current) return then?.();
      move(0, () => {
        put(null);
        then?.();
      });
    };
    const rest = (i: number) => {
      const { roam: may, still: calm, away: gone } = last.current;
      if (!may || calm || gone) return;
      later(() => {
        const { help: offer, away: hidden, roam: room } = last.current;
        if (hidden || !room) return;
        if (i === 1 && offer && !helped.current) {
          helped.current = true;
          return come({ mood: offer.mood, side: offer.from ?? 'right', say: offer.say, options: offer.options }, ASK_MS, () => rest(2));
        }
        if (i < 2) return come({ mood: 'sneak', side: i ? 'left' : 'right' }, PEEK_MS, () => rest(i + 1));
        come({ mood: 'sleep', side: 'right' }, null, () => {});
      }, REST[i]);
    };
    const jump = () => {
      if (last.current.still) return;
      hop.setValue(0);
      Animated.timing(hop, { toValue: 1, duration: 460, easing: Easing.linear, useNativeDriver: NATIVE }).start();
    };
    const speak = (c: InzuCue) => {
      said.add(c.key);
      come({ mood: c.mood, side: c.from ?? 'right', say: c.say, options: c.options }, c.options ? ASK_MS : TALK_MS, () => rest(0));
    };
    const touched = () => {
      const s = now.current;
      if (!s) return rest(0);
      if (s.mood === 'sneak') return leave(() => rest(0));
      if (s.mood !== 'sleep') return;
      // Woken up: a hop, and off he goes.
      put({ ...s, mood: 'hello' });
      jump();
      later(() => leave(() => rest(0)), 1100);
    };
    /** The cue, the room or the screen changed. */
    const settle = (keyChanged: boolean) => {
      const s = now.current;
      if (!s) return rest(0);
      // What he is saying is no longer true, or there is no room to be idle in.
      if (s.say ? keyChanged : !last.current.roam) leave(() => rest(0));
    };
    return { leave, speak, touched, jump, settle, again: () => rest(0), stop: () => clearTimeout(timer.current) };
  }, [place, hop, said]);

  const key = cue?.key ?? null;
  useEffect(() => {
    if (away) return day.leave();
    const next = last.current.cue;
    const changed = lastKey.current !== key;
    lastKey.current = key;
    if (next && !said.has(next.key)) {
      // Typing changes the key with every letter; he waits for the word.
      const t = setTimeout(() => day.speak(next), said.size ? 800 : 500);
      return () => clearTimeout(t);
    }
    day.settle(changed);
  }, [key, away, roam, day, said]);
  useEffect(() => onInzuTouched(day.touched), [day]);
  useEffect(() => day.stop, [day]);

  const pick = useCallback((o: InzuOption) => {
    day.leave(day.again);
    o.onPress();
  }, [day]);

  const mood = scene?.mood;
  const side = scene?.side ?? 'right';
  const h = mood === 'sleep' ? size * 0.72 : size;
  const look = useMemo(() => {
    const dir = side === 'right' ? 1 : -1;
    const sneak = mood === 'sneak';
    // Sneaking, a third of him stays behind the edge.
    const home = sneak ? h * 0.36 : 0;
    const far = h + 30;
    const at = (p: number) => dir * (home + (far - home) * p);
    const up = sneak ? 0.07 : 1;
    const x = place.interpolate({ inputRange: HOPS, outputRange: [at(1), at(0.62), at(0.3), at(0.1), at(0), at(0)] });
    const y = Animated.add(
      place.interpolate({ inputRange: HOPS, outputRange: [0, -h * 0.3 * up, 0, -h * 0.16 * up, 0, 0] }),
      hop.interpolate({ inputRange: [0, 0.2, 0.5, 0.8, 1], outputRange: [0, 0, -h * 0.2, 0, 0] }),
    );
    const flat = sneak ? 0.02 : 0.08;
    const tall = Animated.multiply(
      place.interpolate({ inputRange: HOPS, outputRange: [1, 1, 1 - flat, 1, 1 - flat, 1] }),
      hop.interpolate({ inputRange: [0, 0.2, 0.5, 0.8, 1], outputRange: [1, 0.9, 1.04, 0.92, 1] }),
    );
    const turn = `${dir * (sneak ? -7 : 8)}deg`;
    const rotate = place.interpolate({ inputRange: HOPS, outputRange: [turn, turn, sneak ? turn : '0deg', sneak ? turn : `${dir * 4}deg`, sneak ? turn : '0deg', sneak ? turn : '0deg'] });
    const near = Animated.multiply(
      place.interpolate({ inputRange: HOPS, outputRange: [1, sneak ? 1 : 0.55, 1, sneak ? 1 : 0.76, 1, 1] }),
      hop.interpolate({ inputRange: [0, 0.2, 0.5, 0.8, 1], outputRange: [1, 1, 0.65, 1, 1] }),
    );
    return { x, y, tall, rotate, near };
  }, [side, mood, h, place, hop]);

  if (!scene || !mood) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom, height: 0 }}>
      <Animated.View pointerEvents="box-none" style={[{ position: 'absolute', bottom: 0, [side]: mood === 'sleep' ? 12 : 4, width: h, height: h }, still ? { opacity: place } : { transform: [{ translateX: look.x }] }]}>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 0, opacity: look.near, transform: [{ scaleX: look.near }] }}>
          <InzuShadow size={h} />
        </Animated.View>
        <Animated.View style={still ? undefined : { transformOrigin: '50% 100%', transform: [{ translateY: look.y }, { rotate: look.rotate }, { scaleY: look.tall }] }}>
          <Pressable onPress={() => (mood === 'sleep' || mood === 'sneak' ? day.touched() : day.jump())} accessible={false}>
            <InzuPicture mood={mood} size={h} flip={side === 'left' && (mood === 'sneak' || mood === 'point')} />
          </Pressable>
        </Animated.View>
      </Animated.View>
      {talking && scene.say ? <Bubble say={scene.say} options={scene.options} side={side} gap={h * 0.93} up={h * 0.26} onPick={pick} /> : null}
    </View>
  );
}

function Bubble({ say, options, side, gap, up, onPick }: { say: string; options?: InzuOption[]; side: Side; gap: number; up: number; onPick: (o: InzuOption) => void }) {
  const t = useTheme();
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, speed: 26, bounciness: 9, useNativeDriver: NATIVE }).start();
  }, [pop]);
  const paper = t.scheme === 'dark' ? '#3A1A2C' : '#FFFFFF';
  return (
    <Animated.View
      pointerEvents={options ? 'auto' : 'none'}
      accessibilityLiveRegion="polite"
      style={{
        position: 'absolute', bottom: options ? 3 : up, [side]: gap, maxWidth: 206, borderRadius: 20, paddingHorizontal: 15, paddingVertical: options ? 9 : 11, backgroundColor: paper,
        boxShadow: '0 8px 26px -6px rgba(90,10,48,0.32)', opacity: pop, transformOrigin: side === 'right' ? '100% 80%' : '0% 80%', transform: [{ scale: pop }],
      }}
    >
      <View style={{ position: 'absolute', bottom: 17, [side]: -5, width: 13, height: 13, borderRadius: 3, backgroundColor: paper, transform: [{ rotate: '45deg' }] }} />
      <Txt style={{ fontSize: 16, lineHeight: 21, fontWeight: '700', letterSpacing: -0.2, color: t.color.content }}>{say}</Txt>
      {options ? (
        <View style={{ gap: 6, marginTop: 7 }}>
          {options.map((o, i) => (
            <Pressable
              key={o.label}
              onPress={() => onPick(o)}
              accessibilityRole="button"
              style={({ pressed }) => ({ minHeight: 40, borderRadius: 20, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: i ? t.color.brandSoft : t.color.brand, opacity: pressed ? 0.7 : 1 })}
            >
              <Txt numberOfLines={1} style={{ fontSize: 15, fontWeight: '700', color: i ? t.color.brandStrong : '#FFFFFF' }}>{o.label}</Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
    </Animated.View>
  );
}
