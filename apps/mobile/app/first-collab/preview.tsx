/**
 * The collab screens as the team sees them in Admin > First collab > Screens: the
 * real screens, in a frame, with made-up data and the words being typed right now.
 *
 * Only inside that frame. The console page (same website) sends what to show; a tap
 * does nothing here except tell the console which text was tapped. Nothing is read
 * from or written to anyone's account. In the installed app this is just the collab.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Redirect } from 'expo-router';
import { indiaDay, type FirstCollab } from '@influnet/core';
import { CollabPreviewContext, inCollabFrame, type CollabPreview } from '@/lib/first-collab';
import { useTheme } from '@/lib/theme';
import { FirstCollabCard } from '@/components/first-collab/card';
import { ScreenScroll } from '@/components/ui';
import FirstCollabScreen from './index';
import FirstCollabChat from './chat';

export default function FirstCollabPreview() {
  const [show, setShow] = useState<CollabPreview | null>(null);

  useEffect(() => {
    if (!inCollabFrame()) return;
    const here = window.location.origin;
    const listen = (e: MessageEvent) => {
      if (e.origin === here && e.source === window.parent && e.data?.type === 'collab-preview') setShow(e.data.show as CollabPreview);
    };
    // Scrolling still works; taps and keys never reach the screen.
    const stop = (e: Event) => {
      e.stopImmediatePropagation();
      if (e.type !== 'touchstart' && e.type !== 'pointerdown') e.preventDefault();
      if (e.type === 'click') window.parent.postMessage({ type: 'collab-tap', text: (e.target as HTMLElement).innerText?.trim() ?? '' }, here);
    };
    const taps = ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown'];
    window.addEventListener('message', listen);
    for (const t of taps) window.addEventListener(t, stop, { capture: true, passive: false });
    window.parent.postMessage({ type: 'collab-ready' }, here);
    return () => {
      window.removeEventListener('message', listen);
      for (const t of taps) window.removeEventListener(t, stop, { capture: true });
    };
  }, []);

  if (!inCollabFrame()) return <Redirect href="/first-collab" />;
  if (!show) return null;
  return (
    // A new screen starts from its top; typing keeps the place.
    <CollabPreviewContext.Provider value={show} key={`${show.screen}:${show.state.collab?.status}:${show.state.collab?.post_on}:${show.state.collab?.attempt}:${show.state.collab?.reel_state}:${show.state.collab?.goal_reached_at ? 1 : 0}`}>
      {show.screen === 'chat' || show.screen === 'answers' ? <FirstCollabChat /> : show.screen === 'card' ? <Cards show={show} /> : <FirstCollabScreen />}
    </CollabPreviewContext.Provider>
  );
}

/** Every look of the card, one under the other. */
function Cards({ show }: { show: CollabPreview }) {
  const t = useTheme();
  const c = show.state.collab;
  if (!c) return null;
  const looks: Partial<FirstCollab>[] = [
    { status: 'offered' }, { status: 'accepted' }, { status: 'planned', post_on: indiaDay(3) }, { status: 'planned', post_on: indiaDay() }, { status: 'planned', post_on: indiaDay(-2) },
    { status: 'counting' }, { status: 'counting', reel_checks: [{ key: 'ad', ok: false }] }, { status: 'won' },
    { status: 'won', reel_state: 'missing', reel_due_at: new Date(Date.now() + 2 * 86_400_000).toISOString() }, { status: 'missed' },
  ];
  return (
    <ScreenScroll contentContainerStyle={{ gap: t.spacing.lg, paddingTop: 24 }}>
      {looks.map((look, i) => <View key={i}><FirstCollabCard state={{ ...show.state, collab: { ...c, idea: 'profile', ...look } }} finished /></View>)}
    </ScreenScroll>
  );
}
