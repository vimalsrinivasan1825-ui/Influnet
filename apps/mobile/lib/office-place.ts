/**
 * The place of an office, once, when the person asks for it. The installed app has no
 * location of its own, so a page in the phone's browser asks. office-place.web.ts is
 * the browser's own version.
 */
import { AppState } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { endpoints } from './api';
import { openAndReturn } from './browser-return';
import { API_BASE_URL } from './supabase';

/** Resolves when they are back: to what went wrong, or null. The page saves the place itself. */
export async function shareOfficePlace(): Promise<string | null> {
  const res = await endpoints.startOfficePin<{ path: string }>();
  if (!res.ok || !res.data) return res.error || 'Could not open the map page.';
  const url = `${API_BASE_URL}${res.data.path}`;
  await openAndReturn(() => WebBrowser.openBrowserAsync(url), AppState);
  return null;
}
