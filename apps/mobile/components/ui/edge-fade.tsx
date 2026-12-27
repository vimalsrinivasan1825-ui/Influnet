/**
 * Page colour rising over the last few points of a scroller, just above a fixed
 * button. Without it text that runs past the bottom is sliced in half by the
 * button and reads as two things drawn on top of each other; with it, it reads
 * as "there is more below".
 *
 * `soft` is for a picture that should melt into the page: the colour eases in, so
 * no line shows where the fade begins, and it overlaps the edge by a point to
 * hide the seam. `edge="top"` turns it over.
 *
 * Put it inside the box that holds the scroller, after the scroller.
 */
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

const HARD = [[0, 0], [1, 1]];
const SOFT = [[0, 0], [0.2, 0.06], [0.4, 0.26], [0.6, 0.57], [0.8, 0.86], [0.94, 1], [1, 1]];

export function EdgeFade({ color, height = 28, edge = 'bottom', soft }: { color: string; height?: number; edge?: 'top' | 'bottom'; soft?: boolean }) {
  const down = edge === 'bottom';
  const id = `fade${useId().replace(/\W/g, '')}`;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, [edge]: soft ? -1 : 0, height }}>
      <Svg width="100%" height={height}>
        <Defs>
          <LinearGradient id={id} x1="0" y1={down ? 0 : 1} x2="0" y2={down ? 1 : 0}>
            {(soft ? SOFT : HARD).map(([at, opacity]) => <Stop key={at} offset={at} stopColor={color} stopOpacity={opacity} />)}
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
