/** The bar between two levels: fills once when it appears, in the level's colours. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';

export function LevelBar({ fraction, colors, height = 12, delay = 250, track, min = 0.05 }: {
  fraction: number;
  /** Left and right ends of the fill. */
  colors: [string, string];
  height?: number;
  delay?: number;
  track?: string;
  /** The least it fills. The default is never a bare track: somebody on 10,001
   *  of 25,000 has started this level. */
  min?: number;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  const target = Math.min(1, Math.max(min, fraction));
  const fill = useSharedValue(still ? target : 0);

  useEffect(() => {
    fill.value = still ? target : withDelay(delay, withTiming(target, { duration: 900, easing: Easing.bezier(0.22, 1, 0.36, 1) }));
  }, [fill, target, still, delay]);

  const style = useAnimatedStyle(() => ({ width: fill.value * width }));

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
      style={{ height, borderRadius: height / 2, backgroundColor: track ?? t.color.hairline, overflow: 'hidden' }}
    >
      <Animated.View style={[{ height, borderRadius: height / 2, overflow: 'hidden' }, style]}>
        {width > 0 ? (
          // As wide as the whole bar, so the colour under a point never shifts
          // while the fill travels over it.
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id={`bar${colors[0]}${colors[1]}`.replace(/#/g, '')} x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={colors[0]} />
                <Stop offset="1" stopColor={colors[1]} />
              </LinearGradient>
            </Defs>
            <Rect width={width} height={height} fill={`url(#${`bar${colors[0]}${colors[1]}`.replace(/#/g, '')})`} />
          </Svg>
        ) : null}
      </Animated.View>
    </View>
  );
}
