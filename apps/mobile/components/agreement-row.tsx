/** The agreement of a project in one card: made or not, and who has said yes. */
import { View } from 'react-native';
import { ChevronRight, FileSignature } from 'lucide-react-native';
import type { Agreement } from '@influnet/core';
import { tileShadow, useTheme } from '@/lib/theme';
import type { ProjectEntry } from '@/lib/project-view';
import { PressableScale, Txt } from '@/components/ui';

export function AgreementRow({ agreement, me, partner, onPress }: { agreement?: Agreement<ProjectEntry>; me: string | null | undefined; partner: string; onPress: () => void }) {
  const t = useTheme();
  const mine = agreement?.entry.author?.id === me;
  const waiting = !!agreement && !agreement.yes && !mine;
  const note = !agreement ? 'Make one from a template'
    : agreement.yes ? `${agreement.name}. You both agreed`
    : mine ? `Waiting for ${partner} to agree` : `${partner} sent it. Read it and agree`;
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`Agreement. ${note}`}>
      <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 13, borderRadius: 26, padding: 16, backgroundColor: waiting ? t.color.brand : t.color.surfaceCard }, tileShadow()]}>
        <View style={{ width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: waiting ? 'rgba(255,255,255,0.2)' : t.color.brandSoft }}>
          <FileSignature size={23} strokeWidth={2.1} color={waiting ? t.color.white : t.color.brand} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="title3" style={{ fontWeight: '600', color: waiting ? t.color.white : t.color.content }}>Agreement</Txt>
          <Txt variant="footnote" style={{ color: waiting ? t.color.white : t.color.contentMuted }}>{note}</Txt>
        </View>
        <ChevronRight size={18} color={waiting ? t.color.white : t.color.contentMuted} />
      </View>
    </PressableScale>
  );
}
