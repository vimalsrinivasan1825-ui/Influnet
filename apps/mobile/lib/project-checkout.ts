/** Pay for a project step. The app has no Razorpay of its own, so the website takes the payment. */
import * as WebBrowser from 'expo-web-browser';
import { API_BASE_URL } from './supabase';

/** Resolves to what went wrong, or null. */
export async function payForProject(projectId: string, _stageKey: string): Promise<string | null> {
  await WebBrowser.openBrowserAsync(`${API_BASE_URL}/dashboard/projects/${projectId}`);
  return null;
}
