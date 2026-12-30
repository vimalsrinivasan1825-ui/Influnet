/** One design, live. A web view on phones, a frame on the phone website. */
import { Component, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Platform, View } from 'react-native';
import { API_BASE_URL } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { designById } from '@/lib/page-designs/catalog';
import { designDocument } from '@/lib/page-designs/document';
import type { DesignKind, DesignPerson } from '@/lib/page-designs/person';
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

/** `markedFor` writes a name across the page. Null only for a design they have. */
export function DesignView({ kind, person, markedFor }: { kind: DesignKind; person: DesignPerson; markedFor: string | null }) {
  const t = useTheme();
  const base = API_BASE_URL.replace(/\/$/, '');
  const html = useMemo(() => designDocument(kind, person, { base, markedFor }), [kind, person, base, markedFor]);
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
