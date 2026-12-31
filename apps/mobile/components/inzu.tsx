/**
 * Inzu, the Influnet mascot: a pink starfish in a cap and sunglasses (docs/design/inzu).
 *
 * One still picture per feeling. What makes him real is how the picture comes and goes: he
 * hops in from the edge, squashes as he lands, and his shadow shrinks while he is off the
 * ground. He stands on something (a button, the tab bar), never in the air.
 *
 * `InzuLife` is him inside the app. With a cue he comes in, says one line and leaves. Left
 * alone he sneaks back for a look, goes, sneaks in on the other side, and in the end sits
 * down and sleeps. Touch him in any of these and he answers; while he is out of sight a
 * small button with his face calls him.
 *
 * `InzuStay` is him in login and sign-up: he comes in once and stays until it is done.
 *
 * React Native's own Animated with the native driver, for the reason in landing.tsx. Only
 * `transform` and `opacity` move, and nothing runs while he is away or asleep.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import Reanimated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';
import { onInzuTouched, useInzu, type InzuCue, type InzuMood, type InzuOption } from '@/lib/inzu';
import { PressableScale } from '@/components/ui/motion';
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

/**
 * Answers as the finger lands, not when it lifts: he moves, and a finger that slides still
 * counts. A browser drops a quick tap's press-in, so there it is the click.
 */
export const onTouch = (f: () => void) => (NATIVE ? { onPressIn: f } : { onPress: f });

/** The pool of shadow he stands in: `size` is his height. Its middle is the ground. */
export function InzuShadow({ size }: { size: number }) {
  const w = size * 0.98;
  const h = w * 0.15 + 4;
  return <Image source={SHADOW} contentFit="fill" accessible={false} style={{ position: 'absolute', left: (size - w) / 2, bottom: -h / 2 + size * 0.02, width: w, height: h }} />;
}

/** `shade` draws only his outline, in that colour. */
export const InzuPicture = ({ mood, size, flip, shade, onLoad }: { mood: InzuMood; size: number; flip?: boolean; shade?: string; onLoad?: () => void }) => (
  <Image source={INZU[mood]} contentFit="contain" accessible={false} onLoad={onLoad} tintColor={shade} style={{ width: size, height: size, transform: [{ scaleX: flip ? -1 : 1 }] }} />
);

/** A jump on the spot, for a tap. The shadow under him takes `near`. */
export function useHop(size: number, still: boolean) {
  const hop = useRef(new Animated.Value(0)).current;
  const jump = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (still) return;
    hop.setValue(0);
    Animated.timing(hop, { toValue: 1, duration: 480, easing: Easing.linear, useNativeDriver: NATIVE }).start();
  }, [hop, still]);
  const of = (outputRange: number[]) => hop.interpolate({ inputRange: [0, 0.2, 0.5, 0.8, 1], outputRange });
  const motion = useMemo(
    () => ({ y: of([0, 0, -size * 0.22, 0, 0]), tall: of([1, 0.88, 1.05, 0.91, 1]), near: of([1, 1, 0.62, 1, 1]) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hop, size],
  );
  return { jump, ...motion };
}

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
const PEEK_MS = 4200;
const TALK_MS = 3200;
const ASK_MS = 12_000;
/** Sneaking, this much of him stays behind the edge. */
const HIDDEN = 0.36;

/** From the edge in two hops: 0 is outside, 1 is standing. */
const HOPS = [0, 0.24, 0.46, 0.66, 0.86, 1];

/** What he says when he is touched again and again. */
const TICKLED: { mood: InzuMood; say: string }[] = [
  { mood: 'cheer', say: 'Hehe, that tickles!' },
  { mood: 'proud', say: 'Yes, still me!' },
  { mood: 'hello', say: 'High five!' },
];

/** Him, his shadow, and every way he moves. `peek` 1 is half behind the edge. */
function Figure({ mood, side, size, inset, place, peek, hop, still, lean, onPress }: {
  mood: InzuMood;
  side: Side;
  size: number;
  inset: number;
  place: Animated.Value;
  peek?: Animated.Value;
  hop: Omit<ReturnType<typeof useHop>, 'jump'>;
  still: boolean;
  /** Coming in on tiptoe instead of in hops. */
  lean?: boolean;
  onPress: () => void;
}) {
  const look = useMemo(() => {
    const dir = side === 'right' ? 1 : -1;
    const far = dir * (size + inset + 30);
    const at = (out: number[]) => place.interpolate({ inputRange: HOPS, outputRange: out });
    const x = at([far, far * 0.62, far * 0.3, far * 0.1, 0, 0]);
    const high = lean ? 0.07 : 1;
    const flat = lean ? 0.02 : 0.08;
    const tilt = at(lean ? [-7, -7, -7, -7, -7, -7] : [8, 8, 0, 4, 0, 0]);
    return {
      x: peek ? Animated.add(x, peek.interpolate({ inputRange: [0, 1], outputRange: [0, dir * size * HIDDEN] })) : x,
      y: Animated.add(at([0, -size * 0.3 * high, 0, -size * 0.16 * high, 0, 0]), hop.y),
      tall: Animated.multiply(at([1, 1, 1 - flat, 1, 1 - flat, 1]), hop.tall),
      near: Animated.multiply(at(lean ? [1, 1, 1, 1, 1, 1] : [1, 0.55, 1, 0.76, 1, 1]), hop.near),
      rotate: tilt.interpolate({ inputRange: [-10, 10], outputRange: [`${-10 * dir}deg`, `${10 * dir}deg`] }),
    };
    // `hop` is new on every draw; what is in it only changes with the size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, size, inset, lean, place, peek]);
  return (
    <Animated.View pointerEvents="box-none" style={[{ position: 'absolute', bottom: 0, [side]: inset, width: size, height: size }, still ? { opacity: place } : { transform: [{ translateX: look.x }] }]}>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 0, opacity: look.near, transform: [{ scaleX: look.near }] }}>
        <InzuShadow size={size} />
      </Animated.View>
      <Animated.View style={still ? undefined : { transformOrigin: '50% 100%', transform: [{ translateY: look.y }, { rotate: look.rotate }, { scaleY: look.tall }] }}>
        <Pressable {...onTouch(onPress)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Inzu, your helper">
          <InzuPicture mood={mood} size={size} flip={side === 'left' && (mood === 'sneak' || mood === 'point')} />
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

export function InzuLife(props: Parameters<typeof Life>[0]) {
  return useInzu((s) => s.on) ? <Life {...props} /> : null;
}

function Life({ cue, help, bottom = 0, size = 112, away = false }: {
  cue: InzuCue | null;
  /** What he can do: offered once by himself, and every time he is touched or called. */
  help: InzuCue;
  /** The ground he stands on, from the bottom of the parent. */
  bottom?: number;
  size?: number;
  /** Something else has the screen. He leaves, and starts over when it is free. */
  away?: boolean;
}) {
  const still = useReducedMotion();
  const [scene, setScene] = useState<Scene | null>(null);
  const [talking, setTalking] = useState(false);
  const mood = scene?.mood;
  const h = mood === 'sleep' ? size * 0.72 : size;
  const place = useRef(new Animated.Value(0)).current;
  const peek = useRef(new Animated.Value(0)).current;
  const hop = useHop(h, still);
  const { jump } = hop;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const now = useRef<Scene | null>(null);
  /** Each line once: coming back to the screen does not say it again. */
  const said = useRef(new Set<string>()).current;
  const lastKey = useRef<string | null>(null);
  const helped = useRef(false);
  const tickled = useRef(0);
  const last = useRef({ cue, help, away, still });
  last.current = { cue, help, away, still };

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
        peek.setValue(s.mood === 'sneak' ? 1 : 0);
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
      tickled.current = 0;
      if (!now.current) return then?.();
      move(0, () => {
        put(null);
        then?.();
      });
    };
    const rest = (i: number) => {
      const { still: calm, away: gone } = last.current;
      if (calm || gone) return;
      later(() => {
        if (last.current.away) return;
        const { help: offer } = last.current;
        if (i === 1 && !helped.current) {
          helped.current = true;
          return come({ mood: offer.mood, side: 'right', say: offer.say, options: offer.options }, ASK_MS, () => rest(2));
        }
        if (i < 2) return come({ mood: 'sneak', side: i ? 'left' : 'right' }, PEEK_MS, () => rest(i + 1));
        come({ mood: 'sleep', side: 'right' }, null, () => {});
      }, REST[i]);
    };
    const again = () => rest(0);
    const speak = (c: InzuCue) => {
      said.add(c.key);
      come({ mood: c.mood, side: c.from ?? 'right', say: c.say, options: c.options }, c.options ? ASK_MS : TALK_MS, again);
    };
    /** Touched, or called with the button: he always answers, and asks what is needed. */
    const poke = () => {
      const { help: offer } = last.current;
      helped.current = true;
      const s = now.current;
      if (!s) return come({ mood: 'hello', side: 'right', say: 'Here I am! What now?', options: offer.options }, ASK_MS, again);
      const open = s.options && s.mood !== 'sneak';
      const joke = open ? TICKLED[tickled.current++ % TICKLED.length] : null;
      const line = joke ?? (s.mood === 'sneak' ? { mood: 'cheer' as const, say: 'You found me!' } : s.mood === 'sleep' ? { mood: 'hello' as const, say: "I'm awake! Need a hand?" } : { mood: 'chat' as const, say: 'What do you need?' });
      place.stopAnimation();
      Animated.parallel([
        Animated.timing(place, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }),
        Animated.timing(peek, { toValue: 0, duration: 260, easing: Easing.out(Easing.back(1.6)), useNativeDriver: NATIVE }),
      ]).start();
      put({ side: s.side, ...line, options: offer.options });
      setTalking(true);
      jump();
      later(() => leave(again), ASK_MS);
    };
    /** The page behind him was touched. */
    const touched = () => {
      const s = now.current;
      if (!s) return rest(0);
      // Someone who goes on with the page has no question.
      if (s.options) return leave(again);
      if (s.mood !== 'sleep') return;
      put({ ...s, mood: 'hello' });
      jump();
      later(() => leave(again), 1500);
    };
    return { leave, speak, poke, touched, again, stop: () => clearTimeout(timer.current) };
  }, [place, peek, jump, said]);

  const key = cue?.key ?? null;
  useEffect(() => {
    if (away) return day.leave();
    const next = last.current.cue;
    const changed = lastKey.current !== key;
    lastKey.current = key;
    if (next && !said.has(next.key)) {
      const t = setTimeout(() => day.speak(next), 500);
      return () => clearTimeout(t);
    }
    if (!now.current || changed) day.leave(day.again);
  }, [key, away, day, said]);
  useEffect(() => onInzuTouched(day.touched), [day]);
  useEffect(() => day.stop, [day]);

  const pick = useCallback((o: InzuOption) => {
    day.leave(day.again);
    o.onPress();
  }, [day]);

  if (away && !scene) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom, height: 0 }}>
      {scene && mood ? (
        <>
          <Figure mood={mood} side={scene.side} size={h} inset={mood === 'sleep' ? 12 : 4} place={place} peek={peek} hop={hop} still={still} lean={mood === 'sneak'} onPress={day.poke} />
          {talking && scene.say ? <Bubble key={scene.say} say={scene.say} options={scene.options} side={scene.side} gap={h * 0.93} up={h * 0.26} onPick={pick} /> : null}
        </>
      ) : (
        <CallButton onPress={day.poke} />
      )}
    </View>
  );
}

/** His face at the edge of the screen while he is away. */
function CallButton({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <Reanimated.View entering={FadeIn.duration(220)} style={{ position: 'absolute', right: 0, bottom: 18 }}>
      <PressableScale
        onPress={onPress}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Call Inzu, your helper"
        style={{ width: 58, height: 56, borderTopLeftRadius: 28, borderBottomLeftRadius: 28, overflow: 'hidden', backgroundColor: t.color.brandSoft, borderWidth: 2, borderRightWidth: 0, borderColor: t.scheme === 'dark' ? '#3A1A2C' : '#FFFFFF' }}
      >
        <View style={{ position: 'absolute', left: -15, top: 1 }}><InzuPicture mood="hello" size={86} /></View>
      </PressableScale>
    </Reanimated.View>
  );
}

/** Typing changes the line with every letter; he waits for the word. */
const WORD_MS = 700;
const LINE_MS = 4500;
const DOZE_MS = 16_000;

export function InzuStay(props: Parameters<typeof Stay>[0]) {
  return useInzu((s) => s.on) ? <Stay {...props} /> : null;
}

function Stay({ cue, size, bottom = 0, side = 'right', inset = 6, above }: {
  /** Null keeps him there and quiet. */
  cue: InzuCue | null;
  size: number;
  bottom?: number;
  side?: Side;
  inset?: number;
  /** The bubble goes over his head: there is no room beside him. */
  above?: boolean;
}) {
  const still = useReducedMotion();
  const place = useRef(new Animated.Value(0)).current;
  const [pose, setPose] = useState<InzuMood>(cue?.mood ?? 'hello');
  const [line, setLine] = useState<{ say: string; options?: InzuOption[] } | null>(null);
  const [asleep, setAsleep] = useState(false);
  const h = asleep ? size * 0.78 : size;
  const hop = useHop(h, still);
  const { jump } = hop;
  const hush = useRef<ReturnType<typeof setTimeout>>(undefined);
  const doze = useRef<ReturnType<typeof setTimeout>>(undefined);
  const taps = useRef(0);
  const last = useRef({ cue, asleep, line });
  last.current = { cue, asleep, line };

  const self = useMemo(() => {
    const awake = () => {
      clearTimeout(doze.current);
      setAsleep(false);
      doze.current = setTimeout(() => {
        setLine(null);
        setAsleep(true);
      }, DOZE_MS);
    };
    const say = (mood: InzuMood, text: string, options?: InzuOption[]) => {
      clearTimeout(hush.current);
      awake();
      setPose(mood);
      setLine({ say: text, options });
      // A line with a button stays: it is waiting for an answer.
      if (!options) hush.current = setTimeout(() => setLine(null), LINE_MS);
    };
    return {
      say,
      quiet: () => setLine(null),
      touched: () => {
        if (last.current.asleep) {
          setPose(last.current.cue?.mood ?? 'hello');
          jump();
        }
        awake();
      },
      poke: () => {
        const c = last.current.cue;
        jump();
        // First what to do here; only someone who has just read it gets a joke.
        if (c && last.current.line?.say !== c.say) return say(c.mood, c.say, c.options);
        const joke = TICKLED[taps.current++ % TICKLED.length];
        say(joke.mood, joke.say, c?.options);
      },
      stop: () => {
        clearTimeout(hush.current);
        clearTimeout(doze.current);
      },
    };
  }, [jump]);

  useEffect(() => {
    Animated.timing(place, { toValue: 1, duration: still ? 160 : IN_MS, delay: 380, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }).start();
    const off = onInzuTouched(self.touched);
    return () => {
      off();
      self.stop();
    };
  }, [place, still, self]);

  const key = cue?.key ?? null;
  const spoke = useRef(false);
  useEffect(() => {
    if (!key) return self.quiet();
    const t = setTimeout(() => {
      const c = last.current.cue;
      if (!c) return;
      if (spoke.current) jump();
      spoke.current = true;
      self.say(c.mood, c.say, c.options);
    }, spoke.current ? WORD_MS : IN_MS + 420);
    return () => clearTimeout(t);
  }, [key, self, jump]);

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom, height: 0 }}>
      <Figure mood={asleep ? 'sleep' : pose} side={side} size={h} inset={inset} place={place} hop={hop} still={still} onPress={self.poke} />
      {line && !asleep ? (
        <Bubble
          key={line.say}
          say={line.say}
          options={line.options}
          side={side}
          gap={above ? inset : inset + h * 0.95}
          up={above ? h * 1.04 : h * 0.26}
          above={above ? h * 0.42 : undefined}
          onPick={(o) => {
            self.quiet();
            o.onPress();
          }}
        />
      ) : null}
    </View>
  );
}

function Bubble({ say, options, side, gap, up, above, onPick }: {
  say: string;
  options?: InzuOption[];
  side: Side;
  gap: number;
  up: number;
  /** Over his head: how far in from the side its tail is. */
  above?: number;
  onPick: (o: InzuOption) => void;
}) {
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
        position: 'absolute', bottom: options && above == null ? 3 : up, [side]: gap, maxWidth: 206, borderRadius: 20, paddingHorizontal: 15, paddingVertical: options ? 9 : 11, backgroundColor: paper,
        boxShadow: '0 8px 26px -6px rgba(90,10,48,0.32)', opacity: pop, transformOrigin: side === 'right' ? '100% 90%' : '0% 90%', transform: [{ scale: pop }],
      }}
    >
      <View style={{ position: 'absolute', bottom: above == null ? 17 : -5, [side]: above ?? -5, width: 13, height: 13, borderRadius: 3, backgroundColor: paper, transform: [{ rotate: '45deg' }] }} />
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
