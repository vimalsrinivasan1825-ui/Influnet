/**
 * How a screen arrives in the browser, where the native library draws no slide of
 * its own: it comes in from the right, and from the left when going back. The
 * direction and the movement itself are in platform-setup.web.ts.
 */
import { createElement } from 'react';
import type { ViewStyle } from 'react-native';
import { BackButton } from '@/web/back-button';

export const SCREEN_SLIDE = {
  // Always there: a link can open any screen first, with nothing behind it.
  headerLeft: () => createElement(BackButton),
  headerTitleAlign: /iPhone|iPod/.test(navigator.userAgent) ? 'center' : 'left',
} as const;

export const SCREEN_ENTER = {
  animationName: 'app-screen-in',
  animationDuration: '260ms',
  animationTimingFunction: 'cubic-bezier(.22,1,.36,1)',
} as unknown as ViewStyle;
