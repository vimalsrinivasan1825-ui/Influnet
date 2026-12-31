/** No push notifications in the browser: the app is where those arrive. */
export async function syncPushToken(_opts: { prompt?: boolean } = {}): Promise<void> {}
export async function askPushPermission(): Promise<boolean> {
  return false;
}
export async function askQuietly(): Promise<boolean> {
  return false;
}
export async function clearPushToken(): Promise<void> {}
export function usePushNotificationRouting(_router: unknown, _ready: boolean): void {}
/** 'denied' also keeps the "turn on notifications" card from ever asking here. */
export async function getPushOsStatus(): Promise<'undetermined' | 'granted' | 'denied'> {
  return 'denied';
}
export async function pushSoundOn(): Promise<boolean> {
  return true;
}
