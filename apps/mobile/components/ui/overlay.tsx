/**
 * A card over the whole app, drawn inside it. Use this, not React Native's `Modal`, for
 * anything whose button also changes the page.
 *
 * `Modal` is a window of its own. On an iPhone, a page that closes while such a window is
 * still fading out is emptied at once, but its removal is put off until the window is gone,
 * and that can be never: the empty page stays, white, until the app is restarted. "Yes,
 * approve" on a project step did exactly that (2027-01-02). Where a `Modal` must stay,
 * change the page with `afterWindow`.
 *
 * Fills its parent, so render it at the root of the app.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, Keyboard, Platform, StyleSheet } from 'react-native';
import { Enter } from './motion';

export function Overlay({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  const back = useRef(onBack);
  useEffect(() => { back.current = onBack; }, [onBack]);
  useEffect(() => {
    Keyboard.dismiss();
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back.current(); return true; });
    return () => sub.remove();
  }, []);
  return <Enter distance={0} duration={180} style={[StyleSheet.absoluteFill, { zIndex: 50 }]}>{children}</Enter>;
}

/** Runs once a closing `Modal` has left the screen. */
export const afterWindow = (go: () => void) => { setTimeout(go, Platform.OS === 'ios' ? 500 : 0); };
