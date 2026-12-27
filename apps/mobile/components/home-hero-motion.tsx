/**
 * What moves behind the top of Home: one small loop per level badge, in that
 * badge's own idea, plus one for brands.
 *
 * Every moving piece reads one clock and changes only `transform` and `opacity`,
 * so a frame never lays anything out or redraws an Svg. Stop the clock and it all
 * stops. Keep each loop to about 25 pieces.
 */
import { memo, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import type { HeroLook } from '@/lib/home-hero';

type Move = (t: number) => Pick<ViewStyle, 'opacity' | 'transform'>;

/** One moving piece, placed from the top left of the area. */
function Bit({ clock, move, style, children }: { clock: SharedValue<number>; move: Move; style?: ViewStyle; children?: ReactNode }) {
  const moving = useAnimatedStyle(() => move(clock.value));
  return <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, style, moving]}>{children}</Animated.View>;
}

/** Fixed per piece, from its index: no Math.random in render. */
const rnd = (i: number, n: number) => {
  const x = Math.sin((i + 1) * 12.9898 * n) * 43758.5453;
  return x - Math.floor(x);
};
const many = (n: number, draw: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => draw(i));

interface Scene {
  clock: SharedValue<number>;
  w: number;
  h: number;
  /** Centre of the picture on the right, which most of these move around. */
  x: number;
  y: number;
  c: string;
}

/** Light turning slowly behind the picture. */
function Rays({ clock, x, y, c, n, a }: Scene & { n: number; a: number }) {
  const R = 280;
  const step = (Math.PI * 2) / n;
  const at = (q: number) => `${R + R * Math.cos(q)} ${R + R * Math.sin(q)}`;
  const d = Array.from({ length: n }, (_, i) => `M${R} ${R}L${at(i * step)}L${at(i * step + step * 0.46)}Z`).join('');
  return (
    <Bit
      clock={clock}
      style={{ left: x - R, top: y - R, width: R * 2, height: R * 2 }}
      move={(t) => {
        'worklet';
        return { transform: [{ rotate: `${t * 6.3}deg` }] };
      }}
    >
      <Svg width={R * 2} height={R * 2}>
        <Defs>
          <RadialGradient id="heroRay" cx={R} cy={R} r={R} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={c} stopOpacity={a * 2} />
            <Stop offset="1" stopColor={c} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Path d={d} fill="url(#heroRay)" />
      </Svg>
    </Bit>
  );
}

/** Circles opening out from the picture. */
function Rings({ clock, x, y, c, n, speed }: Scene & { n: number; speed: number }) {
  const R = 300;
  return many(n, (i) => (
    <Bit
      key={i}
      clock={clock}
      style={{ left: x - R, top: y - R, width: R * 2, height: R * 2, borderRadius: R, borderWidth: 4, borderColor: c }}
      move={(t) => {
        'worklet';
        const f = (t * speed + i / n) % 1;
        return { opacity: 0.5 * (1 - f), transform: [{ scale: 0.15 + f * 0.85 }] };
      }}
    />
  ));
}

const STAR = 'M12 0C12.9 7.2 15.9 11.1 24 12 15.9 12.9 12.9 16.8 12 24 11.1 16.8 8.1 12.9 0 12 8.1 11.1 11.1 7.2 12 0Z';

function Twinkles({ clock, w, h, c, n }: Scene & { n: number }) {
  return many(n, (i) => {
    const size = 9 + 17 * rnd(i, 2);
    const speed = 0.7 + rnd(i, 1);
    return (
      <Bit
        key={i}
        clock={clock}
        style={{ left: rnd(i, 3) * w - size / 2, top: rnd(i, 4) * h - size / 2 }}
        move={(t) => {
          'worklet';
          const s = Math.pow(Math.max(0, Math.sin(t * speed + i * 2)), 3);
          return { opacity: s, transform: [{ scale: 0.2 + 0.8 * s }] };
        }}
      >
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Path d={STAR} fill={i % 3 ? c : '#fff'} />
        </Svg>
      </Bit>
    );
  });
}

/** Debut: the sound of a first song. */
function Debut(s: Scene) {
  const n = 24;
  const wide = s.w / n;
  return (
    <>
      <Rays {...s} n={14} a={0.13} />
      {many(n, (i) => (
        <Bit
          key={i}
          clock={s.clock}
          style={{ left: i * wide + 2, top: s.h - 46, width: wide - 5, height: 54, borderRadius: 4, backgroundColor: s.c, opacity: 0.22 }}
          move={(t) => {
            'worklet';
            const up = Math.abs(Math.sin(i * 0.77 + t * 2.1) * Math.sin(i * 0.3 - t * 1.3));
            return { transform: [{ translateY: 38 - 36 * up }] };
          }}
        />
      ))}
    </>
  );
}

/** On the Radar: a sweep, and the spots it finds. */
function Radar({ clock, x, y, c }: Scene) {
  const R = 330;
  const slices = 14;
  const slice = 0.085;
  const at = (q: number) => `${R + R * Math.cos(q)} ${R + R * Math.sin(q)}`;
  return (
    <>
      <Svg width={R * 2} height={R * 2} style={{ position: 'absolute', left: x - R, top: y - R }}>
        {many(7, (i) => <Circle key={i} cx={R} cy={R} r={(i + 1) * 46} stroke={c} strokeOpacity={0.2} strokeWidth={1.3} fill="none" />)}
      </Svg>
      <Bit
        clock={clock}
        style={{ left: x - R, top: y - R, width: R * 2, height: R * 2 }}
        move={(t) => {
          'worklet';
          return { transform: [{ rotate: `${t * 0.95}rad` }] };
        }}
      >
        <Svg width={R * 2} height={R * 2}>
          {many(slices, (i) => (
            <Path key={i} d={`M${R} ${R}L${at(-(i + 1) * slice)}L${at(-i * slice)}Z`} fill={c} fillOpacity={0.34 * (1 - i / slices)} />
          ))}
        </Svg>
      </Bit>
      {many(9, (i) => {
        const bearing = rnd(i, 1) * 6.283;
        const far = 70 + rnd(i, 2) * 230;
        return (
          <Bit
            key={i}
            clock={clock}
            style={{ left: x + Math.cos(bearing) * far - 3.5, top: y + Math.sin(bearing) * far - 3.5, width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#fff' }}
            move={(t) => {
              'worklet';
              const since = (((t * 0.95 - bearing) % 6.283) + 6.283) % 6.283;
              return { opacity: 0.1 + 0.85 * Math.exp(-since * 1.1) };
            }}
          />
        );
      })}
    </>
  );
}

/** Scroll Stopper: a feed that keeps moving, then stops. */
function Feed({ clock, w, h, c }: Scene) {
  const cols = 6;
  const step = 92;
  const rows = 9;
  return (
    <View style={{ position: 'absolute', left: w / 2 - 258, top: h / 2 - 276, width: cols * 86, height: 552, transform: [{ rotate: '-11.5deg' }] }}>
      {many(cols, (col) => (
        <Bit
          key={col}
          clock={clock}
          style={{ left: col * 86 }}
          move={(t) => {
            'worklet';
            // Still for a little over half of each beat, then one tile along.
            const u = (t * 0.32) % 1;
            const eased = u < 0.55 ? 0 : 1 - Math.pow(1 - (u - 0.55) / 0.45, 3);
            // Three tiles repeat, so every third step lands where it began.
            const moved = ((Math.floor(t * 0.32) + eased) % 3) * step;
            return { transform: [{ translateY: col % 2 ? moved - 3 * step : -moved }] };
          }}
        >
          {many(rows, (row) => (
            <View key={row} style={{ width: 74, height: 82, marginBottom: step - 82, borderRadius: 14, backgroundColor: c, opacity: 0.1 + 0.07 * ((col + row) % 3) }} />
          ))}
        </Bit>
      ))}
    </View>
  );
}

/** Crowd Puller: everyone heads for the badge. */
function Crowd(s: Scene) {
  const { clock, x, y, c } = s;
  return (
    <>
      <Rays {...s} n={10} a={0.1} />
      {many(26, (i) => {
        const start = rnd(i, 1);
        const speed = 0.09 + 0.08 * rnd(i, 3);
        const bearing = rnd(i, 2) * 6.283;
        const size = 4 + 6 * rnd(i, 4);
        return (
          <Bit
            key={i}
            clock={clock}
            style={{ left: x - size / 2, top: y - size / 2, width: size, height: size, borderRadius: size / 2, backgroundColor: i % 4 ? c : '#fff' }}
            move={(t) => {
              'worklet';
              const f = (start + t * speed) % 1;
              const r = 360 * Math.pow(1 - f, 1.4) + 34;
              const q = bearing + f * 1.1;
              return {
                opacity: Math.min(1, f * 3) * Math.min(1, (1 - f) * 8) * 0.8,
                transform: [{ translateX: Math.cos(q) * r }, { translateY: Math.sin(q) * r * 0.75 }, { scale: 1 - f * 0.4 }],
              };
            }}
          />
        );
      })}
    </>
  );
}

/** Trendsetter: arrows, all going up. */
function Arrows({ clock, w, h, c }: Scene) {
  return many(16, (i) => {
    const start = rnd(i, 1);
    const speed = 0.1 + 0.12 * rnd(i, 2);
    const half = 10 + rnd(i, 3) * 24;
    const left = rnd(i, 4) * (w + 120) - 80;
    const line = half * 0.2;
    const box = half * 2 + line * 2;
    return (
      <Bit
        key={i}
        clock={clock}
        move={(t) => {
          'worklet';
          const f = (start + t * speed) % 1;
          return { opacity: 0.55 * Math.sin(f * Math.PI), transform: [{ translateX: left + f * 70 - half }, { translateY: h + 40 - f * (h + 130) }] };
        }}
      >
        <Svg width={box} height={half + line * 2}>
          <Path d={`M${line} ${half + line}L${half + line} ${line}L${half * 2 + line} ${half + line}`} stroke={c} strokeWidth={line} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      </Bit>
    );
  });
}

/** Blaze: embers off a fire that is just out of sight. */
function Embers({ clock, w, h, c }: Scene) {
  return (
    <>
      <Bit
        clock={clock}
        move={(t) => {
          'worklet';
          return { opacity: 0.85 + 0.15 * Math.sin(t * 3) };
        }}
      >
        <Svg width={w} height={h}>
          <Defs>
            <LinearGradient id="heroFire" x1="0" y1="1" x2="0" y2="0.2">
              <Stop offset="0" stopColor="#FF8A1F" stopOpacity={0.72} />
              <Stop offset="1" stopColor="#FF8A1F" stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width={w} height={h} fill="url(#heroFire)" />
        </Svg>
      </Bit>
      {many(28, (i) => {
        const start = rnd(i, 1);
        const speed = 0.12 + 0.2 * rnd(i, 2);
        const left = rnd(i, 3) * w;
        const size = 3 + 6 * rnd(i, 4);
        return (
          <Bit
            key={i}
            clock={clock}
            style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: i % 3 ? c : '#fff' }}
            move={(t) => {
              'worklet';
              const f = (start + t * speed) % 1;
              return {
                opacity: 0.9 * (1 - f),
                transform: [{ translateX: left + Math.sin(t * 1.6 + i) * 12 * f }, { translateY: h + 6 - f * h * 1.05 }, { scale: 1 - f * 0.6 }],
              };
            }}
          />
        );
      })}
    </>
  );
}

/** VIP: spotlights finding the door. */
function Spotlights(s: Scene) {
  const { clock, w, h, c } = s;
  const long = h * 1.5;
  return (
    <>
      {[[0.12, 0.34, 0], [0.5, 0.3, 2], [0.9, 0.36, 4]].map(([at, swing, from], i) => (
        <Bit
          key={i}
          clock={clock}
          style={{ left: w * at - 62, top: -14, width: 124, height: long, transformOrigin: 'top' }}
          move={(t) => {
            'worklet';
            return { transform: [{ rotate: `${Math.sin(t * 0.5 + from) * swing}rad` }] };
          }}
        >
          <Svg width={124} height={long}>
            <Defs>
              <LinearGradient id={`heroBeam${i}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={c} stopOpacity={0.55} />
                <Stop offset="0.75" stopColor={c} stopOpacity={0.04} />
                <Stop offset="1" stopColor={c} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Path d={`M57 0H67L124 ${long}H0Z`} fill={`url(#heroBeam${i})`} />
          </Svg>
        </Bit>
      ))}
      <Twinkles {...s} n={12} />
    </>
  );
}

/** Titan: thunder, and lightning. */
function Storm(s: Scene) {
  const { clock, w, h, c } = s;
  const wide = 120;
  return (
    <>
      <Rings {...s} n={4} speed={0.12} />
      {many(3, (b) => {
        let at = wide / 2;
        const d = many(9, (k) => {
          if (k) at = Math.min(wide - 8, Math.max(8, at + (rnd(b * 9 + k, 3) - 0.5) * 50));
          return `${k ? 'L' : 'M'}${at} ${(k * (h + 10)) / 8}`;
        }).join('');
        return (
          <Bit
            key={b}
            clock={clock}
            style={{ top: -5 }}
            move={(t) => {
              'worklet';
              const beat = t * 0.42 + b / 3;
              const q = beat % 1;
              const on = q < 0.16 ? (1 - q / 0.16) * (Math.sin(q * 140) > -0.4 ? 1 : 0.35) : 0;
              // Somewhere else each time.
              const place = Math.abs(Math.sin((Math.floor(beat) * 3 + b + 1) * 12.9898)) * (w - wide);
              return { opacity: on, transform: [{ translateX: place }] };
            }}
          >
            <Svg width={wide} height={h + 10}>
              <Path d={d} stroke={c} strokeOpacity={0.4} strokeWidth={9} strokeLinejoin="round" fill="none" />
              <Path d={d} stroke="#fff" strokeOpacity={0.85} strokeWidth={2.4} strokeLinejoin="round" fill="none" />
            </Svg>
          </Bit>
        );
      })}
    </>
  );
}

/** GOAT: the paper never stops falling. */
function Confetti(s: Scene) {
  const { clock, w, h, c } = s;
  return (
    <>
      <Rays {...s} n={16} a={0.24} />
      {many(26, (i) => {
        const start = rnd(i, 1);
        const speed = 0.06 + 0.07 * rnd(i, 2);
        const size = 6 + 5 * rnd(i, 3);
        const left = rnd(i, 4) * w;
        return (
          <Bit
            key={i}
            clock={clock}
            style={{ width: size, height: size / 2, borderRadius: 1, backgroundColor: i % 4 ? c : '#fff', opacity: 0.85 }}
            move={(t) => {
              'worklet';
              const f = (start + t * speed) % 1;
              return {
                transform: [
                  { translateX: left + Math.sin(t + i) * 14 },
                  { translateY: -12 + f * (h + 24) },
                  { rotate: `${t * 1.4 + i}rad` },
                  // Turning over, drawn flat: a real rotateX makes iOS cut the layers around it.
                  { scaleY: Math.cos(t * 2.6 + i) },
                ],
              };
            }}
          />
        );
      })}
    </>
  );
}

/** Brands: slow waves. */
function Waves({ clock, w, h, c }: Scene) {
  return many(4, (k) => {
    const high = 20 - k * 2;
    const tall = h * (0.58 - k * 0.14) + high * 2;
    const steps = 32;
    // Two waves to a screen and two screens long, so it can slide by one unseen.
    const line = Array.from({ length: steps * 2 + 1 }, (_, i) => `L${((i * w) / steps).toFixed(1)} ${(high + Math.sin((i / steps) * Math.PI * 2 + k * 1.7) * high).toFixed(1)}`).join('');
    return (
      <Bit
        key={k}
        clock={clock}
        style={{ top: h - tall + high, width: w * 2, height: tall }}
        move={(t) => {
          'worklet';
          const f = (t * (0.055 + k * 0.018)) % 1;
          return { transform: [{ translateX: (k % 2 ? f - 1 : -f) * w }] };
        }}
      >
        <Svg width={w * 2} height={tall}>
          <Path d={`M0 ${tall}${line}L${w * 2} ${tall}Z`} fill={c} fillOpacity={0.13} />
        </Svg>
      </Bit>
    );
  });
}

function Superstar(s: Scene) {
  return (
    <>
      <Rays {...s} n={12} a={0.12} />
      <Twinkles {...s} n={24} />
    </>
  );
}

const SCENES: Record<string, (s: Scene) => ReactNode> = {
  debut: Debut,
  on_the_radar: Radar,
  scroll_stopper: Feed,
  crowd_puller: Crowd,
  trendsetter: Arrows,
  blaze: Embers,
  vip: Spotlights,
  superstar: Superstar,
  titan: Storm,
  goat: Confetti,
  brand: Waves,
};

/** The colour itself, corner to corner. */
export function HeroGround({ look, w, h }: { look: HeroLook; w: number; h: number }) {
  const id = `heroGround${look.key}`;
  return (
    <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={look.deep} />
          <Stop offset="1" stopColor={look.light} />
        </LinearGradient>
      </Defs>
      <Rect width={w} height={h} fill={`url(#${id})`} />
    </Svg>
  );
}

export const HeroMotion = memo(function HeroMotion({ clock, look, w, h, x, y }: { clock: SharedValue<number>; look: HeroLook; w: number; h: number; x: number; y: number }) {
  const Moving = SCENES[look.key] ?? Debut;
  const top = Math.min(h, 130);
  return (
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
      <HeroGround look={look} w={w} h={h} />
      <Moving clock={clock} w={w} h={h} x={x} y={y} c={look.glow} />
      {/* A light behind the picture, then shade that keeps the words readable
          whatever is moving behind them. */}
      <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }}>
        <Defs>
          <RadialGradient id="heroGlow" cx={x} cy={y} r={110} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={look.glow} stopOpacity={0.5} />
            <Stop offset="1" stopColor={look.glow} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="heroSide" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={look.deep} stopOpacity={0.82} />
            <Stop offset="0.6" stopColor={look.deep} stopOpacity={0.64} />
            <Stop offset="1" stopColor={look.deep} stopOpacity={0} />
          </LinearGradient>
          {/* Solid at the very top: a pull stretches this same colour above it. */}
          <LinearGradient id="heroTop" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={look.deep} stopOpacity={1} />
            <Stop offset="0.6" stopColor={look.deep} stopOpacity={0.45} />
            <Stop offset="1" stopColor={look.deep} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Circle cx={x} cy={y} r={110} fill="url(#heroGlow)" />
        <Rect width={w * 0.76} height={h} fill="url(#heroSide)" />
        <Rect width={w} height={top} fill="url(#heroTop)" />
      </Svg>
    </View>
  );
});
