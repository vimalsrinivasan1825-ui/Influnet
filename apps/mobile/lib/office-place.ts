/**
 * The place of an office, once, when the person asks for it. The installed app has no
 * location of its own, so a page in the phone's browser asks. office-place.web.ts is
 * the browser's own version.
 */
import * as WebBrowser from 'expo-web-browser';
import { endpoints } from './api';
import { API_BASE_URL } from './supabase';

/** Resolves to what went wrong, or null. The page saves the place itself. */
export async function shareOfficePlace(): Promise<string | null> {
  const res = await endpoints.startOfficePin<{ path: string }>();
  if (!res.ok || !res.data) return res.error || 'Could not open the map page.';
  await WebBrowser.openBrowserAsync(`${API_BASE_URL}${res.data.path}`);
  return null;
}
