import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';
import { Txt } from './text';

export interface Segment<T extends string> {
  value: T;
  label: string;
  /** Optional count, e.g. unread requests. */
  count?: number;
  /** Something unread in there, when a number would not fit. */
  dot?: boolean;
}

const PAD = 4;

/**
 * In-screen switch — Incoming/Sent, Active/Completed. Never for navigation.
 * The white thumb glides to the tapped side; segments are equal widths, so its
 * place follows from the index and nothing has to be measured but the track.
 */
export function SegmentedControl<T extends string>({
  segments,
  value,
  onChange,
}: {
  segments: Segment<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const [track, setTrack] = useState(0);
  const index = Math.max(0, segments.findIndex((s) => s.value === value));
  const width = track > 0 ? (track - PAD * 2 - PAD * (segments.length - 1)) / segments.length : 0;
  const at = useSharedValue(index);

  useEffect(() => {
    at.value = still ? index : withTiming(index, { duration: 320, easing: Easing.bezier(0.22, 1, 0.36, 1) });
  }, [at, index, still]);

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * (width + PAD) }] }));

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setTrack(e.nativeEvent.layout.width)}
      style={{
        flexDirection: 'row',
        backgroundColor: t.color.hairline,
        borderRadius: t.radii.pill,
        padding: PAD,
        gap: PAD,
      }}
    >
      {width > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            // `thumb`, not `card` — see the note in @influnet/tokens. A card's
            // ambient falloff under a 30pt pill is a smudge.
            { position: 'absolute', left: PAD, top: PAD, bottom: PAD, width, borderRadius: t.radii.pill, backgroundColor: t.color.surfaceCard, ...t.shadows.thumb },
            thumb,
          ]}
        />
      ) : null}
      {segments.map((s) => {
        const active = s.value === value;
        return (
          <Pressable
            key={s.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${s.label}${s.count ? `, ${s.count}` : s.dot ? ', unread' : ''}`}
            onPress={() => {
              if (active) return;
              void Haptics.selectionAsync();
              onChange(s.value);
            }}
            style={{
              flex: 1,
              flexDirection: 'row',
              gap: 6,
              alignItems: 'center',
              justifyContent: 'center',
              paddingVertical: 10,
              // Above the thumb on Android, where its elevation would win.
              zIndex: 1,
              elevation: 2,
            }}
          >
            <Txt
              variant="footnote"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={{ flexShrink: 1, color: active ? t.color.content : t.color.contentSoft, fontWeight: active ? '700' : '600' }}
            >
              {s.label}
            </Txt>
            {s.count ? (
              <View
                style={{
                  minWidth: 18,
                  paddingHorizontal: 5,
                  paddingVertical: 1,
                  borderRadius: t.radii.pill,
                  backgroundColor: active ? t.color.content : t.color.hairlineStrong,
                  alignItems: 'center',
                }}
              >
                <Txt variant="caption" style={{ color: active ? t.color.white : t.color.contentSoft, fontSize: 11 }}>
                  {s.count}
                </Txt>
              </View>
            ) : s.dot ? (
              // Out of the row, so it never squeezes the word on a small phone.
              <View style={{ position: 'absolute', top: 7, right: 6, width: 6, height: 6, borderRadius: 3, backgroundColor: t.color.brand2 }} />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
