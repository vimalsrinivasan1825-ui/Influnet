/**
 * The on/off switch.
 *
 * It answers the finger, not the server: it moves the moment it is tapped and
 * saves behind that. It is never disabled while a save is on its way (that is
 * what used to swallow a second tap), so tapping quickly ends on the last
 * choice: one save at a time, and only the latest wish is sent next. If a save
 * fails it goes back to what the server last accepted.
 *
 * iPhone gets the system switch. Android's own one from React Native is the old
 * thin design, so the current one is drawn here.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Switch, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';

/** Saves the new value. Resolve false when it was not saved. */
export type SaveToggle = (next: boolean) => Promise<boolean>;

export function useToggle(value: boolean, save: SaveToggle) {
  const [on, setOn] = useState(value);
  const saved = useRef(value);
  const wanted = useRef(value);
  const busy = useRef(false);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  useEffect(() => {
    if (busy.current) return;
    saved.current = value;
    wanted.current = value;
    setOn(value);
  }, [value]);

  const flip = useCallback(async (next: boolean) => {
    wanted.current = next;
    setOn(next);
    void Haptics.selectionAsync();
    if (busy.current) return;
    busy.current = true;
    while (wanted.current !== saved.current) {
      const target = wanted.current;
      const ok = await saveRef.current(target).catch(() => false);
      if (ok) {
        saved.current = target;
      } else {
        wanted.current = saved.current;
        setOn(saved.current);
      }
    }
    busy.current = false;
  }, []);

  return { on, flip };
}

/** The switch alone, for a row that is itself the button. */
export function ToggleMark({ on, onFlip, label }: { on: boolean; onFlip: (next: boolean) => void; label: string }) {
  const t = useTheme();
  const still = useReducedMotion();
  const at = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    at.value = withTiming(on ? 1 : 0, { duration: still ? 0 : 180 });
  }, [on, at, still]);

  const off = t.color.surfaceMuted;
  const line = t.color.contentMuted;
  const full = t.color.brand;
  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(at.value, [0, 1], [off, full]),
    borderColor: interpolateColor(at.value, [0, 1], [line, full]),
  }));
  const thumb = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(at.value, [0, 1], [line, '#ffffff']),
    transform: [{ translateX: at.value * 20 }, { scale: 0.67 + at.value * 0.33 }],
  }));

  if (Platform.OS === 'ios') {
    return (
      <Switch
        value={on}
        onValueChange={onFlip}
        trackColor={{ true: t.color.brand, false: t.color.hairlineStrong }}
        accessibilityLabel={label}
      />
    );
  }
  return (
    <View pointerEvents="none">
      <Animated.View style={[{ width: 52, height: 32, borderRadius: 16, borderWidth: 2, justifyContent: 'center', paddingLeft: 2 }, track]}>
        <Animated.View style={[{ width: 24, height: 24, borderRadius: 12 }, thumb]} />
      </Animated.View>
    </View>
  );
}

/** A switch that stands on its own. */
export function Toggle({ value, onSave, label }: { value: boolean; onSave: SaveToggle; label: string }) {
  const { on, flip } = useToggle(value, onSave);
  if (Platform.OS === 'ios') return <ToggleMark on={on} onFlip={flip} label={label} />;
  return (
    <Pressable
      onPress={() => void flip(!on)}
      hitSlop={10}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
    >
      <ToggleMark on={on} onFlip={flip} label={label} />
    </Pressable>
  );
}
