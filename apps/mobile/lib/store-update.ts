/**
 * "Update Influnet" for an iPhone that cannot update itself (packages/core/src/store-update.ts
 * says which). Shown at each opening and after a tapped notification, until they update.
 * "Not now" counts for that opening only.
 */
import { Linking, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { create } from 'zustand';
import { APP_STORE_URL, needsAppStore } from '@influnet/core';
import { appVersion } from './build-info';
import { usePopupBusy } from './popup-busy';
import { quietUpdates } from './update-policy';

/** The installed version never changes while the app runs. */
export const storeUpdateNeeded = needsAppStore({ platform: Platform.OS, live: quietUpdates(Updates.channel), version: appVersion() });

export const useStoreUpdate = create<{ due: boolean; up: boolean }>(() => ({ due: storeUpdateNeeded, up: false }));

/** Ask at the next quiet moment on a tab. Does nothing on an app that is new enough. */
export function askForStoreUpdate() {
  if (storeUpdateNeeded) useStoreUpdate.setState({ due: true });
}

/** `asking` holds the other pop-ups back, as the notifications card does. */
export function showStoreUpdate() {
  useStoreUpdate.setState({ due: false, up: true });
  usePopupBusy.setState({ asking: true });
}

export function closeStoreUpdate() {
  if (!useStoreUpdate.getState().up) return;
  useStoreUpdate.setState({ up: false });
  usePopupBusy.setState({ asking: false });
}

export function openAppStore() {
  closeStoreUpdate();
  void Linking.openURL(APP_STORE_URL).catch(() => {});
}
