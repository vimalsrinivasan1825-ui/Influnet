/**
 * How a screen slides in and, more to the point, back out.
 *
 * The usual `slide_from_right` is slow on both phones: 400 ms on Android, and on
 * iPhone the system's own push, whose length cannot be changed. Going back felt
 * heavy next to the tabs. These two are the quick versions already in the native
 * library: 200 ms on Android, and on iPhone the one slide that takes a duration.
 * `animationMatchesGesture` keeps swipe-back following the finger with it.
 */
import { Platform, type ViewStyle } from 'react-native';

export const SCREEN_SLIDE = Platform.OS === 'ios'
  ? ({ animation: 'simple_push', animationDuration: 280, animationMatchesGesture: true } as const)
  : ({ animation: 'ios_from_right' } as const);

/** Nothing extra on a phone: the slide above is the system's. */
export const SCREEN_ENTER: ViewStyle = {};
