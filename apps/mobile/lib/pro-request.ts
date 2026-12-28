/**
 * The creator's own Pro request and, once the team has sent one, its payment
 * card (migration 236). One shared copy: the pop-up and the Plan screen show
 * the same request, and paying in one has to update the other.
 */
import { Alert, Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { create } from 'zustand';
import { endpoints } from './api';
import { API_BASE_URL } from './supabase';
import { HIDE_PRO_PURCHASE } from './use-upgrade';

export interface ProRequest {
  id: string;
  months: number;
  status: 'pending' | 'contacted' | 'approved' | 'declined' | 'cancelled';
  created_at: string;
  /** When the team last acted on it: approved, declined or sent the card. */
  handled_at?: string | null;
  /** pay: waiting for the creator. checking: the team is looking at the receipt. */
  payment: {
    step: 'none' | 'pay' | 'checking' | 'done' | 'closed';
    amount_paise: number;
    message: string | null;
    problem: string | null;
    sent_at: string;
    pay_path: string;
  } | null;
}

/** undefined: not asked yet. null: no request. */
export const useProRequest = create<{ request: ProRequest | null | undefined }>(() => ({ request: undefined }));

// Bumped on sign-out, so a late answer never shows one person's request to another.
let run = 0;
export function resetProRequest() {
  run += 1;
  useProRequest.setState({ request: undefined });
}

export async function loadProRequest(): Promise<void> {
  const mine = run;
  const res = await endpoints.getSubscriptionRequest<{ request: ProRequest | null }>();
  if (mine !== run) return;
  if (res.ok && res.data) useProRequest.setState({ request: res.data.request });
  // Offline keeps what is on screen; a first load that failed shows the form.
  else if (useProRequest.getState().request === undefined) useProRequest.setState({ request: null });
}

/**
 * The payment page: QR code, UPI apps and the receipt. Store builds open it in
 * the phone's browser, because Apple and Google do not allow an outside payment
 * for Pro inside the app (see HIDE_PRO_PURCHASE); other builds open it on top.
 */
export async function openProPayment(payPath: string): Promise<void> {
  const url = `${API_BASE_URL}${payPath}`;
  try {
    if (HIDE_PRO_PURCHASE) await Linking.openURL(url);
    else await WebBrowser.openBrowserAsync(url);
  } catch {
    Alert.alert('Could not open the payment page', 'Please check your connection and try again.');
  }
  void loadProRequest();
}
