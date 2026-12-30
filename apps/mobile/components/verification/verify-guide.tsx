/**
 * The "how to verify" guide on a phone: this phone's own look, this person's own
 * name and link. The drawing is verifyGuideHtml in @influnet/core, shared with the
 * website. Fills its parent.
 */
import { Component, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { VERIFY_GUIDE_STEPS, verifyGuideHtml } from '@influnet/core';
import { API_BASE_URL } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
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

/** The same steps in words, when this phone cannot show the page. */
function Words() {
  const t = useTheme();
  return (
    <View style={{ gap: t.spacing.md, padding: t.spacing.lg, borderRadius: t.radii.xl, backgroundColor: t.color.surfaceCard }}>
      {VERIFY_GUIDE_STEPS.map((s, i) => (
        <Txt key={s} variant="body">{i + 1}. {s}</Txt>
      ))}
    </View>
  );
}

class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    return this.state.broken ? <Words /> : this.props.children;
  }
}

export interface VerifyGuideProps {
  link: string;
  handle?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  followers?: number | null;
}

/** On the phone website there is no Platform to ask. */
const isAndroid = () => (Platform.OS === 'web' ? /android/i.test(globalThis.navigator?.userAgent ?? '') : Platform.OS === 'android');

export function VerifyGuide({ link, handle, name, avatarUrl, followers }: VerifyGuideProps) {
  const t = useTheme();
  const base = API_BASE_URL.replace(/\/$/, '');
  const html = useMemo(
    () => verifyGuideHtml({ phone: isAndroid() ? 'android' : 'ios', dark: t.scheme === 'dark', link, handle, name, avatarUrl, followers, base }),
    [t.scheme, link, handle, name, avatarUrl, followers, base],
  );
  const [attempt, setAttempt] = useState(0);
  const kills = useRef(0);
  // Phones close a web page's process when memory is low; unhandled, Android closes the app with it.
  const gone = () => {
    kills.current += 1;
    setAttempt(kills.current > 2 ? -1 : kills.current);
    return true;
  };

  if (Platform.OS === 'web') {
    return <iframe title="How to verify your Instagram" srcDoc={html} style={{ border: 0, width: '100%', height: '100%', display: 'block' }} />;
  }
  if (!WebViewComponent || attempt < 0) return <Words />;
  return (
    <Guard>
      <WebViewComponent
        key={attempt}
        source={{ html, baseUrl: `${base}/` }}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={(r: { url: string }) => r.url === `${base}/` || r.url === base || r.url.startsWith('about:')}
        onContentProcessDidTerminate={gone}
        onRenderProcessGone={gone}
        setSupportMultipleWindows={false}
        scrollEnabled={false}
        showsVerticalScrollIndicator={false}
        // Android closes the app over a value of the wrong type: see design-view.tsx.
        {...(Platform.OS === 'ios' ? { allowsLinkPreview: false, textInteractionEnabled: false } : { textZoom: 100, overScrollMode: 'never' })}
        style={{ flex: 1, backgroundColor: 'transparent' }}
      />
    </Guard>
  );
}
