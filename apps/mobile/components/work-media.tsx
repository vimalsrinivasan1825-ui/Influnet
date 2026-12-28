/** The work itself: a video that plays in the app, its small picture on a card, and links. */
import { Component, type ReactNode } from 'react';
import { Alert, Linking, View } from 'react-native';
import { Image } from 'expo-image';
import { Link2, Play } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { isImageUrl, isVideoUrl, videoStill, type ProjectEntry } from '@/lib/project-view';
import { PressableScale, Txt } from '@/components/ui';

// No video module is in the installed app, and one cannot arrive in an update, so a
// video plays in a web view. A build without that view opens it in the browser.
let WebViewComponent: any;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  WebViewComponent = require('react-native-webview').WebView;
} catch {
  WebViewComponent = undefined;
}

/** Opens in the app the link belongs to (Drive, YouTube, Instagram), where the person is signed in. */
export const openLink = (url: string) =>
  void Linking.openURL(url).catch(() => Alert.alert('Could not open this link', 'Copy it and open it in your browser.'));

const safe = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const page = (uri: string, still: string | null) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:#111114}video{width:100%;height:100%;object-fit:contain}</style><video src="${safe(uri)}" ${still ? `poster="${safe(still)}"` : ''} controls playsinline preload="metadata"></video>`;

class Guard extends Component<{ instead: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.instead : this.props.children; }
}

export function VideoBox({ uri, height }: { uri: string; height: number }) {
  const still = videoStill(uri);
  const instead = <Still uri={still} height={height} play label="Play the video in your browser" onPress={() => openLink(uri)} />;
  if (!WebViewComponent || !/^https:\/\//i.test(uri)) return instead;
  return (
    <Guard instead={instead}>
      <View style={{ height, borderRadius: 24, overflow: 'hidden', backgroundColor: '#111114' }}>
        <WebViewComponent
          source={{ html: page(uri, still) }}
          originWhitelist={['*']}
          style={{ flex: 1, backgroundColor: '#111114' }}
          scrollEnabled={false}
          allowsInlineMediaPlayback
          allowsFullscreenVideo
          mediaPlaybackRequiresUserAction={false}
        />
      </View>
    </Guard>
  );
}

function Still({ uri, height, play, label, onPress }: { uri: string | null; height: number; play?: boolean; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <View style={{ height, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#111114' }}>
        {uri ? <Image source={{ uri }} contentFit="cover" transition={150} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} /> : null}
        {play ? (
          <View style={{ width: 58, height: 58, borderRadius: 29, paddingLeft: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.white }}>
            <Play size={24} color={t.color.brand} fill={t.color.brand} />
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

/** What was sent, small, on the pink card: tap it to open the whole thing. */
export function WorkPeek({ entry, label, onPress }: { entry: ProjectEntry; label: string; onPress: () => void }) {
  const t = useTheme();
  const file = entry.file_url;
  if (file && isVideoUrl(file)) return <Still uri={videoStill(file)} height={150} play label={label} onPress={onPress} />;
  if (file && isImageUrl(file)) return <Still uri={file} height={150} label={label} onPress={onPress} />;
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <View style={{ borderRadius: 18, padding: 14, gap: 6, backgroundColor: 'rgba(0,0,0,0.14)' }}>
        {entry.body ? <Txt variant="callout" numberOfLines={3} style={{ color: t.color.white }}>{entry.body}</Txt> : null}
        {entry.link_url || file ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Link2 size={16} color={t.color.white} />
            <Txt variant="footnote" style={{ color: t.color.white, fontWeight: '600' }}>{entry.link_url ? 'Has a link' : entry.file_name ?? 'Has a file'}</Txt>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

/** A 48-point square that says what kind of thing an entry is. */
export function EntryThumb({ entry, children }: { entry: ProjectEntry; children: ReactNode }) {
  const t = useTheme();
  const file = entry.file_url;
  const video = !!file && isVideoUrl(file);
  const uri = file ? (video ? videoStill(file) : isImageUrl(file) ? file : null) : null;
  return (
    <View style={{ width: 48, height: 48, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: video ? '#111114' : t.color.surface }}>
      {uri ? <Image source={{ uri }} contentFit="cover" style={{ position: 'absolute', width: 48, height: 48 }} /> : null}
      {video ? <Play size={18} color={t.color.white} fill={t.color.white} /> : uri ? null : children}
    </View>
  );
}
