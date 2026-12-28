/** Slow turning light behind a medal, and paper falling past it. */
import { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

const WEDGES = 14;

/** `halo` is the white glow in the middle. `pace` 2 is half speed. */
export function Rays({ size, color, halo = true, pace = 1 }: { size: number; color: string; halo?: boolean; pace?: number }) {
  const still = useReducedMotion();
  const turn = useSharedValue(0);
  const grow = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (still) return;
    grow.value = withDelay(180 * pace, withTiming(1, { duration: 700 * pace, easing: Easing.out(Easing.cubic) }));
    turn.value = withRepeat(withTiming(1, { duration: 32_000 * pace, easing: Easing.linear }), -1);
    return () => cancelAnimation(turn);
  }, [still, turn, grow, pace]);
  const style = useAnimatedStyle(() => ({
    opacity: grow.value,
    transform: [{ rotate: `${turn.value * 360}deg` }, { scale: 0.6 + grow.value * 0.4 }],
  }));

  const c = size / 2;
  const wedges = useMemo(() => {
    const step = (Math.PI * 2) / WEDGES;
    const at = (a: number) => `${c + c * Math.cos(a)} ${c + c * Math.sin(a)}`;
    return Array.from({ length: WEDGES }, (_, i) => `M${c} ${c}L${at(i * step)}L${at(i * step + step * 0.46)}Z`).join('');
  }, [c]);
  const id = color.replace('#', '');

  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={`ray${id}`} cx={c} cy={c} r={c} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={color} stopOpacity={0.42} />
            <Stop offset="0.55" stopColor={color} stopOpacity={0.16} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={`halo${id}`} cx={c} cy={c} r={c * 0.62} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#fff" stopOpacity={1} />
            <Stop offset="1" stopColor="#fff" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <G>
          <Path d={wedges} fill={`url(#ray${id})`} />
          {halo ? <Circle cx={c} cy={c} r={c * 0.62} fill={`url(#halo${id})`} /> : null}
        </G>
      </Svg>
    </Animated.View>
  );
}

const PIECES = 34;

/** One scrap of paper: thrown up from behind the medal, then drifting down. */
function Scrap({ i, color, from, width, height, pace }: { pace: number; i: number; color: string; from: { x: number; y: number }; width: number; height: number }) {
  const v = useSharedValue(0);
  // Fixed per scrap, from its index: no Math.random in render.
  const r = (n: number) => {
    const x = Math.sin((i + 1) * 12.9898 * n) * 43758.5453;
    return x - Math.floor(x);
  };
  const endX = (r(1) - 0.5) * width * 1.15;
  const peak = -(90 + r(2) * from.y * 0.75);
  const turns = 360 + r(3) * 900;
  const w = 6 + r(4) * 6;
  const h = r(5) > 0.5 ? w * 0.5 : w;

  useEffect(() => {
    v.value = withDelay(r(6) * 260 * pace, withTiming(1, { duration: (2300 + r(7) * 1500) * pace, easing: Easing.out(Easing.quad) }));
    return () => cancelAnimation(v);
    // Each scrap is thrown once, when it mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const style = useAnimatedStyle(() => ({
    opacity: interpolate(v.value, [0, 0.04, 0.78, 1], [0, 1, 1, 0]),
    transform: [
      { translateX: endX * v.value },
      { translateY: interpolate(v.value, [0, 0.3, 1], [0, peak, height - from.y]) },
      { rotate: `${turns * v.value}deg` },
      { rotateX: `${turns * 1.4 * v.value}deg` },
    ],
  }));
  return <Animated.View style={[{ position: 'absolute', left: from.x, top: from.y, width: w, height: h, borderRadius: r(8) > 0.7 ? w / 2 : 1.5, backgroundColor: color }, style]} />;
}

export function PaperBurst({ colors, top, pace = 1 }: { colors: string[]; top: number; pace?: number }) {
  const still = useReducedMotion();
  const { width, height } = useWindowDimensions();
  if (still) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: PIECES }, (_, i) => (
        <Scrap key={i} i={i} pace={pace} color={colors[i % colors.length]} from={{ x: width / 2, y: top }} width={width} height={height} />
      ))}
    </View>
  );
}
