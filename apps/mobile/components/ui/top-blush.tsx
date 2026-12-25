/** A very light pink at the top of a white card, gone by the middle. For the few
 *  lead cards on a screen, not for every card. Put it first inside the card. */
import { useId, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

export function TopBlush({ radius }: { radius: number }) {
  const [{ w, h }, setSize] = useState({ w: 0, h: 0 });
  const id = `b${useId().replace(/\W/g, '')}`;
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {w > 0 && h > 0 ? (
        <Svg width={w} height={h}>
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#FFE6F2" />
              <Stop offset="0.28" stopColor="#FFF4F9" />
              <Stop offset="0.52" stopColor="#FFFFFF" />
            </LinearGradient>
          </Defs>
          <Rect width={w} height={h} fill={`url(#${id})`} />
        </Svg>
      ) : null}
    </View>
  );
}
