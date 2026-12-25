/** The soft coloured ground a medal stands on. Fills its parent; measured, because
 *  an absolutely placed Svg has no size of its own to take a percentage of. */
import { useId, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Path, RadialGradient, Stop, LinearGradient, Rect } from 'react-native-svg';

export function TintGround({ tint, curve = 0, glow = { x: 0.5, y: 0.5 } }: {
  tint: [string, string];
  /** How far the bottom edge bows down, in points. */
  curve?: number;
  /** Where the light behind the medal is centred. */
  glow?: { x: number; y: number };
}) {
  const [{ w, h }, setSize] = useState({ w: 0, h: 0 });
  const id = useId().replace(/\W/g, '');
  const shape = `M0 0H${w}V${h - curve}Q${w / 2} ${h + curve} 0 ${h - curve}Z`;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {w > 0 && h > 0 ? (
        <Svg width={w} height={h}>
          <Defs>
            <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={tint[0]} />
              <Stop offset="1" stopColor={tint[1]} stopOpacity={0.3} />
            </LinearGradient>
            <RadialGradient id={`r${id}`} cx={w * glow.x} cy={h * glow.y} r={Math.max(w, h) * 0.45} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#fff" stopOpacity={0.95} />
              <Stop offset="1" stopColor="#fff" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={w} height={h} fill="#fff" />
          <Path d={shape} fill={tint[0]} />
          <Path d={shape} fill={`url(#g${id})`} />
          <Path d={shape} fill={`url(#r${id})`} />
        </Svg>
      ) : null}
    </View>
  );
}
