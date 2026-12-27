/** The four published legal pages (apps/web/src/app/legal), opened in the in-app browser. */
import * as WebBrowser from 'expo-web-browser';
import { FileText, Lock, Mail, RotateCcw } from 'lucide-react-native';
import { API_BASE_URL } from '@/lib/supabase';
import { ScreenScroll, SETTING_TINT, SettingsGroup, SettingsRow } from '@/components/ui';

const PAGES = [
  { slug: 'terms', title: 'Terms of Service', hint: 'The rules for using Influnet', icon: FileText, tint: SETTING_TINT.grey },
  { slug: 'privacy', title: 'Privacy Policy', hint: 'What we collect and why', icon: Lock, tint: SETTING_TINT.blue },
  { slug: 'refunds', title: 'Refunds and cancellations', hint: 'When a payment can be returned', icon: RotateCcw, tint: SETTING_TINT.green },
  { slug: 'contact', title: 'Contact us', hint: 'Reach the team', icon: Mail, tint: SETTING_TINT.pink },
];

export default function LegalScreen() {
  return (
    <ScreenScroll>
      <SettingsGroup>
        {PAGES.map((p) => (
          <SettingsRow key={p.slug} icon={p.icon} tint={p.tint} title={p.title} hint={p.hint} onPress={() => void WebBrowser.openBrowserAsync(`${API_BASE_URL}/legal/${p.slug}`)} />
        ))}
      </SettingsGroup>
    </ScreenScroll>
  );
}
