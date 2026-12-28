/**
 * A creator's public page: the REAL web `/<username>` page in a WebView (see
 * components/profile-web-view.tsx), so the app shows exactly what a visitor sees
 * on the site. Opened from the basic page in ../[username].tsx, which holds the
 * buttons, and by a creator looking at their own page.
 */
import { useLocalSearchParams } from 'expo-router';
import { ProfileWebView } from '@/components/profile-web-view';

export default function CreatorPublicPage() {
  const { username, name } = useLocalSearchParams<{ username: string; name?: string }>();
  return <ProfileWebView username={username} title={name || undefined} />;
}
