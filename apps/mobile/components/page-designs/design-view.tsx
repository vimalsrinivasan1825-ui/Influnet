/** One design, live. A web view on phones, a frame on the phone website. */
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Platform, View } from 'react-native';
import { API_BASE_URL } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { designById } from '@/lib/page-designs/catalog';
import { designDocument, stillsDocument, type StillBox } from '@/lib/page-designs/document';
import type { DesignKind, DesignPerson } from '@influnet/core/page-designs';
import { Txt } from '@/components/ui';

// Native module: an old installed app may not have it. See profile-web-view.tsx.
let WebViewComponent: any;
if (Platform.OS !== 'web') {
  try {
    WebViewComponent = require('react-native-webview').WebView;
  } catch {
    WebViewComponent = undefined;
  }
}

/** The still picture, when this phone cannot show the page itself. */
class Fallback extends Component<{ kind: DesignKind; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    return this.state.broken ? <Still kind={this.props.kind} /> : this.props.children;
  }
}

function Still({ kind }: { kind: DesignKind }) {
  return (
    <View style={{ flex: 1 }}>
      <Image source={designById(kind)!.art} resizeMode="cover" style={{ width: '100%', flex: 1 }} />
      <Txt variant="footnote" center style={{ padding: 12 }}>Update the app to see it move with your own work.</Txt>
    </View>
  );
}

/** `top` is the height of the status bar the page runs under. */
export function DesignView({ kind, person, top }: { kind: DesignKind; person: DesignPerson; top: number }) {
  const t = useTheme();
  const base = API_BASE_URL.replace(/\/$/, '');
  const html = useMemo(() => designDocument(kind, person, { base, top }), [kind, person, base, top]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const kills = useRef(0);
  // Phones close a web page's process when memory is low; unhandled, Android closes the app with it.
  const gone = () => {
    kills.current += 1;
    if (kills.current > 2) setFailed(true);
    else setAttempt((n) => n + 1);
    return true;
  };

  if (Platform.OS === 'web') {
    return <iframe title={`Preview of ${designById(kind)!.name}`} data-design={kind} srcDoc={html} style={{ border: 0, width: '100%', height: '100%', display: 'block' }} />;
  }
  if (!WebViewComponent || failed) return <Still kind={kind} />;
  return (
    <Fallback kind={kind}>
      <WebViewComponent
        key={attempt}
        source={{ html, baseUrl: `${base}/` }}
        originWhitelist={['*']}
        // It is one page with nothing to open: any other address is a way out.
        onShouldStartLoadWithRequest={(r: { url: string }) => r.url === `${base}/` || r.url === base || r.url.startsWith('about:')}
        onLoadEnd={() => setReady(true)}
        onContentProcessDidTerminate={gone}
        onRenderProcessGone={gone}
        setSupportMultipleWindows={false}
        // Android hands every one of these to native code and closes the app if a value
        // is not the exact type it expects. `dataDetectorTypes` did that (a word where it
        // wants a list), so nothing meant for iPhones only is sent to Android.
        {...(Platform.OS === 'ios'
          ? { allowsBackForwardNavigationGestures: false, allowsLinkPreview: false, textInteractionEnabled: false, bounces: false }
          : { textZoom: 100, overScrollMode: 'never' })}
        showsVerticalScrollIndicator={false}
        style={{ flex: 1, backgroundColor: t.color.surface }}
      />
      {ready ? null : (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surface }}>
          <ActivityIndicator color={t.color.brand} />
        </View>
      )}
    </Fallback>
  );
}

/**
 * Small pictures of the designs, filled with this creator's own photo and work.
 * Fills its parent; `boxes` are places inside it. All of them share ONE web view
 * and stop moving after a moment (see STOP in document.ts).
 *
 * `onState('failed')` means show the bundled pictures instead: an old app, or a
 * phone too short of memory.
 */
export function DesignStills({ boxes, person, radius, onState }: { boxes: StillBox[]; person: DesignPerson; radius: number; onState: (s: 'ready' | 'failed') => void }) {
  const base = API_BASE_URL.replace(/\/$/, '');
  const html = useMemo(() => stillsDocument(boxes, person, { base, radius }), [boxes, person, base, radius]);
  const fill = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };
  const missing = Platform.OS !== 'web' && !WebViewComponent;
  useEffect(() => { if (missing) onState('failed'); }, [missing, onState]);
  // The page has loaded, but the photos and fonts in it land a moment later.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const loaded = () => { timer.current = setTimeout(() => onState('ready'), 350); };
  const gone = () => { onState('failed'); return true; };

  if (missing) return null;
  if (Platform.OS === 'web') {
    return <View pointerEvents="none" style={fill}><iframe title="Your page in each look" data-stills="1" srcDoc={html} onLoad={loaded} style={{ border: 0, width: '100%', height: '100%', display: 'block', background: 'transparent' }} /></View>;
  }
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={fill}>
      <WebViewComponent
        source={{ html, baseUrl: `${base}/` }}
        originWhitelist={['*']}
        onLoadEnd={loaded}
        onError={gone}
        onContentProcessDidTerminate={gone}
        onRenderProcessGone={gone}
        setSupportMultipleWindows={false}
        scrollEnabled={false}
        showsVerticalScrollIndicator={false}
        // Android closes the app over a value of the wrong type: see DesignView.
        {...(Platform.OS === 'ios' ? { allowsLinkPreview: false, textInteractionEnabled: false } : { textZoom: 100, overScrollMode: 'never' })}
        style={{ flex: 1, backgroundColor: 'transparent' }}
      />
    </View>
  );
}
