/**
 * "Get your business verified", wherever a brand goes before it is approved: what is
 * missing, that we are checking, or the one thing to fix. Draws nothing for everybody else.
 */
import { useEffect } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { ArrowRight } from 'lucide-react-native';
import { businessStepText, type BusinessCheck } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { useFetch } from '@/lib/use-fetch';
import { PressableScale, Txt } from '@/components/ui';

export const BUSINESS_CHECK_KEY = 'business-check';

/** `flush`: inside a page that already has side margins. */
export function BusinessCheckCard({ flush }: { flush?: boolean }) {
  const waiting = useSession((s) => s.profile?.role === 'business_owner' && !!s.profile.approval_status && s.profile.approval_status !== 'approved');
  return waiting ? <Card flush={flush} /> : null;
}

function Card({ flush }: { flush?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const loadProfile = useSession((s) => s.loadProfile);
  const { data } = useFetch(() => endpoints.getBusinessCheck<{ check: BusinessCheck }>(), { cacheKey: BUSINESS_CHECK_KEY });
  const check = data?.check;
  const verified = check?.step === 'verified';
  // Approved while the app was open: the rest of the app learns it here.
  useEffect(() => { if (verified) void loadProfile().catch(() => {}); }, [verified, loadProfile]);
  if (!check || verified) return null;

  const { title, body, button } = businessStepText(check);
  const quiet = check.step === 'sent';
  const ink = quiet ? t.color.content : t.color.white;
  return (
    <View style={flush ? null : { paddingHorizontal: t.spacing.screen, paddingTop: t.spacing.md }}>
      <PressableScale onPress={() => router.push('/business-verification')} accessibilityRole="button" accessibilityLabel={`${title}. ${body}`}>
        <View style={[{ gap: 14, padding: 18, borderRadius: 26, backgroundColor: quiet ? t.color.surfaceCard : t.color.content }, t.shadows.card]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ flex: 1, gap: 3 }}>
              <Txt variant="title2" style={{ color: ink }}>{title}</Txt>
              <Txt variant="footnote" numberOfLines={4} style={{ color: ink, opacity: 0.78 }}>{body}</Txt>
            </View>
            <Image source={quiet ? ART.calendar : check.step === 'fix' ? ART.search : ART.badge} contentFit="contain" accessible={false} style={{ width: 68, height: 68 }} />
          </View>
          {quiet ? null : (
            <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, height: 42, paddingHorizontal: 18, borderRadius: 21, backgroundColor: t.color.brand }}>
              <Txt variant="bodyStrong" style={{ color: t.color.white }}>{button}</Txt>
              <ArrowRight size={17} strokeWidth={2.4} color={t.color.white} />
            </View>
          )}
        </View>
      </PressableScale>
    </View>
  );
}
