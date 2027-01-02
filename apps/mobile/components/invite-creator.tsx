/**
 * A search that found nobody, and the creators already invited (migration 303). The
 * server says who can be invited, so the app keeps no copy of that rule.
 */
import { useState } from 'react';
import { Share, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { INVITE_TEXT, STARS_NOTE, inviteMessage, type BrandInvite, type BrandInvites } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { HOME_SCENE } from '@/lib/home-art';
import { useTheme } from '@/lib/theme';
import { useFetch } from '@/lib/use-fetch';
import { Button, Card, Divider, ListGroup, SectionLabel, Txt } from '@/components/ui';

const share = (i: BrandInvite) => Share.share({ message: inviteMessage(i) }).catch(() => {});

export function InviteCard({ handle }: { handle: string }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function invite() {
    setBusy(true);
    setProblem(null);
    const res = await endpoints.inviteCreator<{ invite: BrandInvite }>(handle);
    setBusy(false);
    if (!res.ok || !res.data) return setProblem(res.error || 'That did not go through. Please try again.');
    await share(res.data.invite);
  }

  return (
    <Card style={{ marginTop: t.spacing.lg, alignItems: 'center' }}>
      <Image source={HOME_SCENE.profile} contentFit="contain" accessible={false} style={{ width: 120, height: 120 }} />
      <Txt variant="title3" center style={{ marginTop: t.spacing.sm }}>{INVITE_TEXT.title(handle)}</Txt>
      <Txt variant="callout" tone="soft" center style={{ marginTop: t.spacing.xs }}>{INVITE_TEXT.body}</Txt>
      <Button label={busy ? 'One moment…' : INVITE_TEXT.button} size="md" disabled={busy} onPress={() => void invite()} style={{ alignSelf: 'stretch', marginTop: t.spacing.lg }} />
      {problem ? <Txt variant="footnote" center style={{ marginTop: t.spacing.sm, color: t.color.danger }}>{problem}</Txt> : null}
      <Txt variant="caption" tone="muted" center style={{ marginTop: t.spacing.md }}>Check the spelling first. {STARS_NOTE}</Txt>
    </Card>
  );
}

/** Draws nothing until somebody was invited. */
export function InvitedCreators() {
  const t = useTheme();
  const router = useRouter();
  const { data } = useFetch(() => endpoints.getBrandInvites<BrandInvites>(), { cacheKey: 'brand-invites' });
  if (!data?.invites?.length) return null;
  return (
    <View style={{ marginTop: t.spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <SectionLabel>Creators you invited</SectionLabel>
        {data.stars ? <Txt variant="footnote" tone="soft">{`${data.stars} stars`}</Txt> : null}
      </View>
      <ListGroup>
        {data.invites.map((i, n) => {
          const here = i.creator;
          return (
            <View key={i.id}>
              {n > 0 ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.lg }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>{here?.name ?? `@${i.handle}`}</Txt>
                  <Txt variant="footnote" tone="muted">{here ? INVITE_TEXT.joined : i.joined_at ? 'Joined' : INVITE_TEXT.waiting}</Txt>
                </View>
                {here ? (
                  <Button label="Send request" size="md" onPress={() => router.push({ pathname: '/requests/new', params: { to: here.user_id, name: here.name } })} />
                ) : i.joined_at ? null : (
                  <Button label="Share again" size="md" variant="secondary" onPress={() => void share(i)} />
                )}
              </View>
            </View>
          );
        })}
      </ListGroup>
    </View>
  );
}
