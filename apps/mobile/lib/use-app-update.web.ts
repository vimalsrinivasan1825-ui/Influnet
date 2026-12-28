/** A web page is always the newest version. */
import type { AppUpdateState } from './use-app-update';

export type { AppUpdateState };
const nothing = () => {};
export function useAppUpdate(_enabled: boolean) {
  return { state: 'idle' as AppUpdateState, forceRestart: false, download: async () => {}, restart: nothing, dismiss: nothing };
}
