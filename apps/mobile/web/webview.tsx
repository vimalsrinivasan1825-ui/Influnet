/** react-native-webview, for the one page the app embeds: our own public profile. */
import { createElement, useEffect } from 'react';

export function WebView({ source, onLoadStart, onLoadEnd }: { source: { uri: string }; onLoadStart?: () => void; onLoadEnd?: () => void }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onLoadStart?.(), [source.uri]);
  return createElement('iframe', {
    src: source.uri,
    title: 'Profile',
    onLoad: onLoadEnd,
    style: { flex: 1, width: '100%', height: '100%', border: 0 },
  });
}
