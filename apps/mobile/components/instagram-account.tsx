/**
 * Which Instagram this is about: the logo, the account we found, and a way to change
 * it. Also what a creator sees when the owner of the name they typed verified it.
 */
import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { normalizeSocialHandle, shortCount } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { refreshSetup, useAppCards } from '@/lib/app-cards';
import { findInstagramOnce, rememberInstagram, useInstagramFound } from '@/lib/instagram-found';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { useSocialConnect } from '@/lib/use-social-connect';
import { SocialConnectField } from '@/components/social-connect-field';
import { InstagramIcon } from '@/components/social-icons';
import { Avatar, Button, Card, Txt } from '@/components/ui';

export function InstagramAccount({ handle, verified = false, onChanged }: { handle: string; verified?: boolean; onChanged: () => void }) {
  const t = useTheme();
  const userId = useSession((s) => s.session?.user.id);
  const lost = useAppCards((s) => s.setup?.lost_handle);
  const found = useInstagramFound(handle);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = useSocialConnect('instagram', draft);
  const open = editing || !handle;

  useEffect(() => {
    void findInstagramOnce(userId, handle);
  }, [userId, handle]);

  /** A verified one comes off brands' side the moment it is changed, so say that first. */
  function use() {
    if (normalizeSocialHandle('instagram', draft) === handle.toLowerCase()) return setError('That is the one you have now.');
    if (!verified) return void save();
    Alert.alert('Change your Instagram?', `@${handle} comes off your profile, and so does your Verified badge, until you verify the new one.`, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Change it', style: 'destructive', onPress: () => void save() },
    ]);
  }

  async function save() {
    setBusy(true);
    setError(null);
    const res = await endpoints.saveSocial({ platform: 'instagram', handle: draft });
    if (res.ok) {
      rememberInstagram(userId, draft, connect.profile);
      await Promise.all([useSession.getState().loadProfile(), refreshSetup()]);
      setEditing(false);
      setDraft('');
      connect.reset();
      onChanged();
    } else setError(res.error || 'Could not save it. Please try again.');
    setBusy(false);
  }

  return (
    <View style={{ gap: t.spacing.md }}>
      {lost && !handle ? (
        <View style={{ gap: 4, padding: t.spacing.lg, borderRadius: t.radii.lg, backgroundColor: t.color.warnSoft }}>
          <Txt variant="bodyStrong">@{lost} belongs to someone else</Txt>
          <Txt variant="callout" tone="soft">Its owner verified it, so it is no longer on your account. Your account is safe. Add your own Instagram to go on.</Txt>
        </View>
      ) : null}
      {open ? (
        <Card style={{ gap: t.spacing.md }}>
          <SocialConnectField platform="instagram" label={handle ? 'Your new Instagram' : 'Your Instagram'} value={draft} onChangeText={(v) => { setDraft(v); setError(null); }} connect={connect} privateOk error={error} />
          {['connected', 'private', 'error'].includes(connect.status) ? <Button variant="brand" label="Use this account" loading={busy} onPress={use} /> : null}
          {handle ? <Button variant="ghost" size="md" label="Keep the one I have" onPress={() => { setEditing(false); setDraft(''); setError(null); }} /> : null}
        </Card>
      ) : (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <View>
            <Avatar uri={found?.avatarUrl} name={found?.name ?? handle} size={52} />
            <View style={{ position: 'absolute', right: -5, bottom: -4, padding: 2, borderRadius: 8, backgroundColor: t.color.surfaceCard }}>
              <InstagramIcon size={20} />
            </View>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="bodyStrong" numberOfLines={1}>{found?.name || `@${handle}`}</Txt>
            <Txt variant="footnote" tone="muted" numberOfLines={1}>
              {[found?.name ? `@${handle}` : null, !verified && found?.followers != null ? `${shortCount(found.followers)} followers` : null, verified ? 'Verified' : 'Not verified yet'].filter(Boolean).join(' · ')}
            </Txt>
          </View>
          <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel="Change your Instagram" hitSlop={12}>
            <Txt variant="footnote" style={{ fontWeight: '700', color: t.color.brand }}>Change</Txt>
          </Pressable>
        </Card>
      )}
    </View>
  );
}
