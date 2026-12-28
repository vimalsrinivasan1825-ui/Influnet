/** expo-web-browser: the app is already in a browser, so a page simply opens. */
import { openUrl } from './open-url';

export async function openBrowserAsync(url: string) {
  openUrl(url);
  return { type: 'opened' as const };
}
export async function openAuthSessionAsync(url: string) {
  openUrl(url);
  return { type: 'dismiss' as const };
}
export const maybeCompleteAuthSession = () => ({ type: 'failed' as const, message: '' });
