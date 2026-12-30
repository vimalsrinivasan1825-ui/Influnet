/** A click for each step of something being dragged. Put `sound` anywhere on the screen. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { TICK_GAP, TICK_JS } from './tick-page';

const PAGE = { html: `<!doctype html><html><body><script>${TICK_JS}</script></body></html>` };

export function useTick() {
  const web = useRef<WebView>(null);
  const last = useRef(0);
  // After the screen has opened, so it does not slow the opening down.
  const [on, setOn] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOn(true), 350);
    return () => clearTimeout(timer);
  }, []);
  const tick = useCallback(() => {
    const now = Date.now();
    if (now - last.current < TICK_GAP) return;
    last.current = now;
    web.current?.injectJavaScript('window.__tick&&window.__tick();true;');
  }, []);
  const sound = useMemo(() => (on ? (
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ position: 'absolute', width: 1, height: 1, opacity: 0.01 }}>
      <WebView ref={web} source={PAGE} originWhitelist={['*']} mediaPlaybackRequiresUserAction={false} allowsInlineMediaPlayback scrollEnabled={false} style={{ width: 1, height: 1, backgroundColor: 'transparent' }} />
    </View>
  ) : null), [on]);
  return { tick, sound };
}
