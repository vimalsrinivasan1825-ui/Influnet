/**
 * A creator's own links: shop, blog, podcast, course. They show on the public page.
 * Every change is saved at once. A new address fills in the empty fields from
 * the page itself; what the creator typed is never replaced.
 */
import { useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { ChevronRight, ImagePlus, Link2, Plus } from 'lucide-react-native';
import { MAX_PROFILE_LINKS, MAX_PROFILE_LINK_DESCRIPTION, MAX_PROFILE_LINK_TITLE, normalizeProfileLinkUrl, profileLinkProblem, type ProfileLink } from '@influnet/core';
import { useFeatureSeen } from '@/lib/feature-seen';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache, useFetch } from '@/lib/use-fetch';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { uploadImage } from '@/lib/upload';
import { Button, EmptyState, ErrorState, Field, ScreenScroll, Sheet, SkeletonCard, Txt, type SheetRef } from '@/components/ui';

/** Which one is open: a place in the list, or a new one. */
type Editing = { at: number | null; title: string; url: string; description: string; image: string };
const BLANK: Editing = { at: null, title: '', url: '', description: '', image: '' };

export default function LinksScreen() {
  useFeatureSeen('links');
  const t = useTheme();
  const router = useRouter();
  const username = useSession((s) => s.profile?.username);
  const sheet = useRef<SheetRef>(null);
  const { data, error, loading, refreshing, refresh, setData } = useFetch(() => endpoints.getProfile<{ profile: { profile_links?: ProfileLink[] } }>());
  const [edit, setEdit] = useState<Editing>(BLANK);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<'page' | 'photo' | null>(null);
  // Which opening of the sheet is on screen, so a slow answer cannot fill the next link.
  const turn = useRef(0);
  const read = useRef('');
  const links = data?.profile.profile_links ?? [];

  const open = (at: number | null) => {
    setEdit(at === null ? BLANK : { ...BLANK, at, ...links[at] });
    setProblem(null);
    setBusy(null);
    turn.current += 1;
    read.current = at === null ? '' : links[at].url;
    sheet.current?.expand();
  };

  const store = async (next: ProfileLink[]) => {
    setSaving(true);
    const res = await endpoints.updateProfile({ profile_links: next });
    setSaving(false);
    if (!res.ok) {
      setProblem(res.error ?? 'Could not save it. Please try again.');
      return;
    }
    setData((was) => (was ? { ...was, profile: { ...was.profile, profile_links: next } } : was));
    invalidateFetchCache('profile-public');
    invalidateFetchCache('profile-full');
    sheet.current?.close();
  };

  const readPage = async () => {
    const url = normalizeProfileLinkUrl(edit.url);
    if (url === read.current || profileLinkProblem({ title: 'link', url })) return;
    read.current = url;
    const mine = turn.current;
    setBusy('page');
    const res = await endpoints.previewLink<{ title: string | null; description: string | null; image: string | null }>(url);
    if (mine !== turn.current) return;
    setBusy(null);
    const page = res.ok ? res.data : null;
    if (page) setEdit((e) => ({ ...e, title: e.title || page.title || '', description: e.description || page.description || '', image: e.image || page.image || '' }));
  };

  const pickPhoto = async () => {
    const mine = turn.current;
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
    const photo = res.canceled ? null : res.assets[0];
    if (!photo) return;
    setBusy('photo');
    try {
      const { url } = await uploadImage({ uri: photo.uri, fileName: photo.fileName, mimeType: photo.mimeType }, 'profile');
      if (mine === turn.current) setEdit((e) => ({ ...e, image: url }));
    } catch (err) {
      if (mine === turn.current) setProblem(err instanceof Error ? err.message : 'Could not upload it. Please try again.');
    }
    if (mine === turn.current) setBusy(null);
  };

  const save = () => {
    const link: ProfileLink = {
      title: edit.title.trim(),
      url: normalizeProfileLinkUrl(edit.url),
      ...(edit.description.trim() ? { description: edit.description.trim() } : {}),
      ...(edit.image ? { image: edit.image } : {}),
    };
    const wrong = profileLinkProblem(link);
    if (wrong) return setProblem(wrong);
    void store(edit.at === null ? [...links, link] : links.map((l, n) => (n === edit.at ? link : l)));
  };

  const remove = () =>
    Alert.alert('Remove this link?', edit.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void store(links.filter((_, n) => n !== edit.at)) },
    ]);

  return (
    <View style={{ flex: 1 }}>
      <ScreenScroll refreshing={refreshing} onRefresh={refresh} contentContainerStyle={{ paddingTop: t.spacing.sm, gap: t.spacing.md }}>
        {loading ? (
          <><SkeletonCard /><SkeletonCard /></>
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : (
          <>
            {links.length === 0 ? (
              <EmptyState title="Add your first link" body="Your shop, blog, podcast or course. It shows on your public page." />
            ) : (
              <Txt variant="callout" tone="muted">These show on your public page.</Txt>
            )}
            {links.map((l, n) => (
              <Pressable
                key={`${n}-${l.url}`}
                onPress={() => open(n)}
                accessibilityRole="button"
                accessibilityLabel={`${l.title}. ${l.url}. Edit`}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 20, backgroundColor: t.color.surfaceCard, opacity: pressed ? 0.7 : 1 }, t.shadows.card]}
              >
                {l.image ? (
                  <Image source={{ uri: l.image }} style={{ width: 46, height: 46, borderRadius: 14 }} contentFit="cover" />
                ) : (
                  <View style={{ width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brandSoft }}>
                    <Link2 size={21} color={t.color.brand} />
                  </View>
                )}
                <View style={{ flex: 1, gap: 1 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>{l.title}</Txt>
                  {l.description ? <Txt variant="footnote" numberOfLines={2}>{l.description}</Txt> : null}
                  <Txt variant="footnote" tone="muted" numberOfLines={1}>{l.url.replace(/^https?:\/\//, '')}</Txt>
                </View>
                <ChevronRight size={18} color={t.color.contentMuted} />
              </Pressable>
            ))}
            {links.length < MAX_PROFILE_LINKS ? (
              <Button label="Add a link" icon={<Plus size={20} color={t.color.white} />} onPress={() => open(null)} />
            ) : (
              <Txt variant="footnote" tone="muted" center>You have all {MAX_PROFILE_LINKS} links. Remove one to add another.</Txt>
            )}
            {links.length > 0 && username ? (
              <Button label="See my public page" variant="secondary" onPress={() => router.push({ pathname: '/creator/public/[username]', params: { username } })} />
            ) : null}
          </>
        )}
      </ScreenScroll>

      <Sheet ref={sheet} title={edit.at === null ? 'Add a link' : 'Edit link'}>
        <View style={{ gap: t.spacing.lg }}>
          <Field label="Web address" value={edit.url} onChangeText={(url) => setEdit((e) => ({ ...e, url }))} onBlur={() => void readPage()} placeholder="myshop.in" autoCapitalize="none" autoCorrect={false} keyboardType="url" hint={busy === 'page' ? 'Getting the name and picture from the page' : undefined} error={problem} />
          <Field label="Name" value={edit.title} onChangeText={(title) => setEdit((e) => ({ ...e, title }))} placeholder="My shop" maxLength={MAX_PROFILE_LINK_TITLE} />
          <Field label="Description (optional)" value={edit.description} onChangeText={(description) => setEdit((e) => ({ ...e, description }))} placeholder="What people find there" maxLength={MAX_PROFILE_LINK_DESCRIPTION} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 64, height: 64, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brandSoft }}>
              {edit.image ? <Image source={{ uri: edit.image }} style={{ width: 64, height: 64 }} contentFit="cover" /> : <ImagePlus size={24} color={t.color.brand} />}
            </View>
            <View style={{ flex: 1 }}>
              <Button label={edit.image ? 'Change' : 'Add a picture'} variant="secondary" onPress={() => void pickPhoto()} loading={busy === 'photo'} disabled={busy !== null || saving} />
            </View>
            {edit.image ? <Button label="Remove" variant="ghost" onPress={() => setEdit((e) => ({ ...e, image: '' }))} disabled={busy !== null || saving} /> : null}
          </View>
          <Button label="Save" onPress={save} loading={saving} disabled={saving || busy === 'photo' || !edit.title.trim() || !edit.url.trim()} />
          {edit.at === null ? null : <Button label="Remove this link" variant="ghost" onPress={remove} disabled={saving} />}
        </View>
      </Sheet>
    </View>
  );
}
