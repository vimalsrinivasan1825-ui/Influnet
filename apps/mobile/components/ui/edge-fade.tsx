/**
 * Page colour rising over the last few points of a scroller, just above a fixed
 * button. Without it text that runs past the bottom is sliced in half by the
 * button and reads as two things drawn on top of each other; with it, it reads
 * as "there is more below".
 *
 * Put it inside the box that holds the scroller, after the scroller.
 */
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

export function EdgeFade({ color, height = 28 }: { color: string; height?: number }) {
  const id = `fade${useId().replace(/\W/g, '')}`;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }}>
      <Svg width="100%" height={height}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="1" stopColor={color} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
