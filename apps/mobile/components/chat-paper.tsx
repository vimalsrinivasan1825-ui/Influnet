/**
 * The drawn paper behind a conversation: creator and brand doodles on warm beige.
 *
 * A thread is read rather than scanned, and it has no cards to hold it together.
 * The paper makes the bubbles stand ON something and marks the thread as a
 * different kind of screen. It has to be plainly visible: the first version was
 * 3.5% ink on white and people could not tell it was there.
 *
 * One picture as wide as the window, then the same one flipped below it so the
 * lines meet at the join. Sized from the window, not from the thread, so it stays
 * put when the keyboard opens instead of shrinking with the space above it.
 */
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';

const PAPER = require('@/assets/chat/paper.webp');
/** The picture's own ground, so nothing flashes white while it loads. */
const PAPER_BG = '#EFE7DE';
/** Height over width of the picture. */
const RATIO = 1.5;

export function ChatPaper({ enabled = true, children }: {
  /** Off falls back to the app's ordinary ground: see the display sheet. */
  enabled?: boolean;
  children: ReactNode;
}) {
  const win = useWindowDimensions();
  if (!enabled) return <>{children}</>;
  const sheet = { width: win.width, height: win.width * RATIO };
  return (
    <View style={{ flex: 1, backgroundColor: PAPER_BG }}>
      {/* Inert: it covers the whole thread and must not take a tap from a bubble. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
        <Image source={PAPER} contentFit="fill" accessible={false} style={sheet} />
        <Image source={PAPER} contentFit="fill" accessible={false} style={[sheet, { transform: [{ scaleY: -1 }] }]} />
      </View>
      {children}
    </View>
  );
}
