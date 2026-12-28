/** One creator who applied: who they are, what they ask for, and your answer. */
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import type { PublicLevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { formatCurrency } from '@/lib/format';
import { CreatorProof } from '@/components/level-up/creator-proof';
import { Avatar, Button, Card, Txt } from '@/components/ui';

export interface Application {
  id: string;
  pitch: string;
  proposed_rate: number | null;
  status: string;
  creator?: { id: string; name: string | null } | null;
  /** Level, badges, rating and reply time. Null when Level Up is off. */
  level_up?: PublicLevelUp | null;
  /** Brand only: enough to open the creator's page and write to them. */
  applicant?: { username: string | null; avatarUrl: string | null; niche: string | null; city: string | null; requestStatus: string | null };
}
export type ApplicantAct = 'accept' | 'shortlist' | 'decline' | 'message';

const TAG: Record<string, string> = { shortlisted: 'On your shortlist', accepted: 'You said yes', declined: 'You said no', withdrawn: 'They took it back' };

export function ApplicantCard({ app, campaignTitle, open, busy, project, onAct }: {
  app: Application;
  campaignTitle: string;
  /** False once the campaign is closed: the server takes no new yes then. */
  open: boolean;
  busy: ApplicantAct | null;
  /** The project their yes became. */
  project?: { id: string | number } | null;
  onAct: (act: ApplicantAct) => void;
}) {
  const t = useTheme();
  const router = useRouter();
  const name = app.creator?.name || 'Creator';
  const short = name.split(' ')[0];
  const page = app.applicant?.username;
  const asked = app.applicant?.requestStatus;
  const undecided = app.status === 'applied' || app.status === 'shortlisted';
  const tag = TAG[app.status];
  const button = (label: string, act: ApplicantAct, variant: 'brand' | 'secondary') => (
    <Button label={label} variant={variant} size={variant === 'brand' ? 'lg' : 'md'} loading={busy === act} disabled={!!busy} onPress={() => onAct(act)} style={variant === 'secondary' ? { flexGrow: 1, minHeight: 48 } : undefined} />
  );

  return (
    <Card style={{ borderRadius: 28, padding: 18, gap: 14 }}>
      <Pressable
        accessibilityRole={page ? 'button' : undefined}
        accessibilityLabel={page ? `See ${name}'s profile` : name}
        disabled={!page}
        onPress={() => page && router.push({ pathname: '/creator/[username]', params: { username: page, name } })}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, opacity: pressed ? 0.7 : 1 })}
      >
        <Avatar uri={app.applicant?.avatarUrl} name={name} seed={app.creator?.id} size={62} />
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Txt variant="title3" numberOfLines={1}>{name}</Txt>
          {app.applicant?.niche || app.applicant?.city ? (
            <Txt variant="footnote" tone="muted" numberOfLines={1}>{[app.applicant.niche, app.applicant.city].filter(Boolean).join(' · ')}</Txt>
          ) : null}
          {page ? <Txt variant="footnote" style={{ color: t.color.brand, fontWeight: '600' }}>View profile</Txt> : null}
        </View>
        {page ? <ChevronRight size={18} color={t.color.contentMuted} /> : null}
      </Pressable>

      {tag || app.proposed_rate ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          {app.proposed_rate ? <Txt variant="title2" style={{ fontVariant: ['tabular-nums'] }}>{formatCurrency(app.proposed_rate)}</Txt> : <View />}
          {tag ? (
            <View style={{ borderRadius: 15, paddingHorizontal: 12, height: 30, justifyContent: 'center', backgroundColor: app.status === 'shortlisted' || app.status === 'accepted' ? t.color.brandSoft : t.color.surface }}>
              <Txt variant="footnote" style={{ fontWeight: '600', color: app.status === 'shortlisted' || app.status === 'accepted' ? t.color.brandStrong : t.color.contentSoft }}>{tag}</Txt>
            </View>
          ) : null}
        </View>
      ) : null}
      <Txt variant="body" tone="soft">{app.pitch}</Txt>
      <CreatorProof levelUp={app.level_up} />

      {project ? <Button label="Go to project" variant="brand" onPress={() => router.push(`/projects/${project.id}` as never)} /> : null}
      {app.status === 'accepted' && app.creator?.id ? button(`Message ${short}`, 'message', project ? 'secondary' : 'brand') : null}
      {undecided ? (
        <View style={{ gap: 8 }}>
          {open ? button('Say yes and open a chat', 'accept', 'brand') : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {app.status === 'applied' ? button('Shortlist', 'shortlist', 'secondary') : null}
            {button('No thanks', 'decline', 'secondary')}
          </View>
          {!app.creator?.id ? null : asked === 'accepted' ? (
            <Quiet label={`Message ${short}`} onPress={() => onAct('message')} />
          ) : asked === 'pending' || asked === 'on_hold' ? (
            <Txt variant="footnote" tone="muted" center>You sent {short} a request. Waiting for an answer.</Txt>
          ) : (
            <Quiet
              label={`Send ${short} a request instead`}
              onPress={() => router.push({ pathname: '/requests/new', params: { to: app.creator!.id, name, title: campaignTitle } })}
            />
          )}
        </View>
      ) : null}
      {app.status === 'declined' ? button('Put on the shortlist', 'shortlist', 'secondary') : null}
    </Card>
  );
}

function Quiet({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Txt variant="callout" center style={{ fontWeight: '600', color: t.color.brand }}>{label}</Txt>
    </Pressable>
  );
}
