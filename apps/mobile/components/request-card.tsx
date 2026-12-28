/**
 * One request in the list. Who it is from and what they pay on the first line,
 * what they are asking for under it, and the answer buttons on the card itself
 * while it is still waiting on you.
 *
 * The buttons open the request with its confirm sheet already up; nothing is
 * accepted or declined from the list in one tap.
 */
import { View } from 'react-native';
import { ShieldAlert } from 'lucide-react-native';
import { flowOf } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { formatCurrency, timeAgo } from '@/lib/format';
import { PersonAvatar } from '@/components/person-avatar';
import { Badge, Button, PressableScale, Txt } from '@/components/ui';

export interface RequestCardData {
  id: string;
  budget: number | null;
  created_at: string;
  partnerId: string;
  partnerName: string | null;
  partnerUsername?: string | null;
  /** The ask itself: its title, or the opening of the message. */
  ask: string | null;
  /** The deal's own state, already resolved from `deal_state ?? status`. */
  state: string;
  stateLabel: string;
  stateTone: 'ok' | 'warn' | 'brand' | 'neutral' | 'danger';
  project: { title: string; current_stage?: string | null; flow_key?: string | null } | null;
  /** Creator-side only: the sending business has not been approved by us. */
  unverifiedSender?: boolean;
}

export function RequestCard({
  data,
  isCreator,
  featured,
  onPress,
  onAnswer,
}: {
  data: RequestCardData;
  isCreator: boolean;
  /** The first request waiting on you. Its Accept is the pink one. */
  featured?: boolean;
  onPress: () => void;
  onAnswer: (action: 'accept' | 'decline') => void;
}) {
  const t = useTheme();
  const canAnswer = isCreator && (data.state === 'pending' || data.state === 'on_hold');
  // The list pairs a request with the two parties' latest project, which can be
  // a different deal while this one is still unanswered.
  const project = data.state === 'in_progress' || data.state === 'completed' ? data.project : null;
  const when = `${isCreator ? 'Received' : 'Sent'} ${timeAgo(data.created_at)}`;
  const ask = project?.title ?? data.ask;

  const flow = project?.current_stage ? flowOf({ flow_key: project.flow_key }) : null;
  const step = flow && project?.current_stage ? flow.stages.indexOf(project.current_stage) : -1;

  // The buttons sit beside the pressable part, not inside it: a screen reader
  // treats a pressable card as one element and would never reach them.
  return (
    <View style={[{ borderRadius: 28, backgroundColor: t.color.surfaceCard, padding: 18, gap: 14 }, t.shadows.card]}>
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[data.partnerName ?? 'Someone', data.stateLabel, ask, when].filter(Boolean).join('. ')}
    >
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <PersonAvatar id={data.partnerId} role={isCreator ? 'business_owner' : 'influencer'} username={data.partnerUsername} name={data.partnerName} size={52} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt variant="title3" numberOfLines={1}>
              {data.partnerName || 'Someone'}
            </Txt>
            <Txt variant="footnote" tone="muted" numberOfLines={1}>
              {when}
            </Txt>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 5 }}>
            <Txt style={{ fontSize: 18, lineHeight: 23, fontWeight: '600', letterSpacing: -0.4, fontVariant: ['tabular-nums'] }}>
              {data.budget ? formatCurrency(data.budget) : 'Open budget'}
            </Txt>
            {canAnswer && data.state === 'pending' ? null : <Badge label={data.stateLabel} tone={data.stateTone} />}
          </View>
        </View>

        {ask ? (
          <Txt variant="callout" tone="soft" numberOfLines={2}>
            {ask}
          </Txt>
        ) : null}

        {flow && step >= 0 && data.state === 'in_progress' ? (
          <View style={{ gap: 8 }}>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: t.color.surface, overflow: 'hidden' }}>
              <View style={{ width: `${Math.round(((step + 1) / flow.stages.length) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: t.color.content }} />
            </View>
            <Txt variant="footnote" tone="muted" numberOfLines={1}>
              {`Stage ${step + 1} of ${flow.stages.length} · ${flow.labels[project!.current_stage!] ?? project!.current_stage}`}
            </Txt>
          </View>
        ) : null}

        {data.unverifiedSender ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ShieldAlert size={15} color={t.color.contentMuted} />
            <Txt variant="footnote" tone="muted" style={{ flex: 1 }}>
              Influnet hasn't verified this business yet.
            </Txt>
          </View>
        ) : null}

      </View>
    </PressableScale>
        {canAnswer ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label="Decline" variant="secondary" size="md" style={{ flex: 1 }} onPress={() => onAnswer('decline')} />
            <Button label="Accept" variant={featured ? 'brand' : 'primary'} size="md" style={{ flex: 1 }} onPress={() => onAnswer('accept')} />
          </View>
        ) : null}
    </View>
  );
}
