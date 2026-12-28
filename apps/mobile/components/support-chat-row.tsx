/** Influnet Support at the top of Messages: a pink card, apart from the chats. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { SUPPORT_LINE, SUPPORT_NAME, type SupportChatMessage } from '@influnet/core';
import { PressableScale, Txt } from '@/components/ui';
import { endpoints } from '@/lib/api';
import { formatInboxTime } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import { useFetch } from '@/lib/use-fetch';

export function SupportChatRow() {
  const t = useTheme();
  const router = useRouter();
  const { data } = useFetch(
    () => endpoints.getSupportChat<{ last: SupportChatMessage | null; unread: number }>({ summary: true }),
    { cacheKey: 'support-summary' },
  );
  const last = data?.last;
  const unread = data?.unread ?? 0;
  const line = last ? `${last.from_admin ? '' : 'You: '}${last.body}` : SUPPORT_LINE;

  return (
    <PressableScale
      onPress={() => router.push('/support')}
      accessibilityRole="button"
      accessibilityLabel={`${SUPPORT_NAME}${unread ? `, ${unread} unread` : ''}. ${line}`}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 26, padding: 14, backgroundColor: t.color.brandSoft, borderWidth: 1, borderColor: t.color.brandRing }}>
        <Image source={require('@/assets/icon.png')} accessible={false} style={{ width: 50, height: 50, borderRadius: 16 }} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.spacing.sm }}>
            <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1, color: t.color.brandStrong }}>{SUPPORT_NAME}</Txt>
            {last ? <Txt variant="caption" style={{ color: t.color.brandStrong }}>{formatInboxTime(last.created_at)}</Txt> : null}
          </View>
          <Txt variant="footnote" numberOfLines={last ? 1 : 2} style={{ color: unread ? t.color.content : t.color.contentSoft, fontWeight: unread ? '600' : '400' }}>{line}</Txt>
        </View>
        {unread ? (
          <View style={{ minWidth: 21, height: 21, paddingHorizontal: 6, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brand }}>
            <Txt variant="caption" style={{ color: t.color.white, fontSize: 11, fontWeight: '700' }}>{unread > 99 ? '99+' : unread}</Txt>
          </View>
        ) : (
          <ChevronRight size={18} color={t.color.brandStrong} />
        )}
      </View>
    </PressableScale>
  );
}
