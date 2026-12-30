/**
 * A creator's own links: shop, blog, podcast, course. They show on the public page.
 * Every change is saved at once.
 */
import { useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, Link2, Plus } from 'lucide-react-native';
import { MAX_PROFILE_LINKS, MAX_PROFILE_LINK_TITLE, normalizeProfileLinkUrl, profileLinkProblem, type ProfileLink } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache, useFetch } from '@/lib/use-fetch';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { Button, EmptyState, ErrorState, Field, ScreenScroll, Sheet, SkeletonCard, Txt, type SheetRef } from '@/components/ui';

/** Which one is open: a place in the list, or a new one. */
type Editing = { at: number | null; title: string; url: string };

export default function LinksScreen() {
  const t = useTheme();
  const router = useRouter();
  const username = useSession((s) => s.profile?.username);
  const sheet = useRef<SheetRef>(null);
  const { data, error, loading, refreshing, refresh, setData } = useFetch(() => endpoints.getProfile<{ profile: { profile_links?: ProfileLink[] } }>());
  const [edit, setEdit] = useState<Editing>({ at: null, title: '', url: '' });
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const links = data?.profile.profile_links ?? [];

  const open = (at: number | null) => {
    setEdit(at === null ? { at, title: '', url: '' } : { at, ...links[at] });
    setProblem(null);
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

  const save = () => {
    const link = { title: edit.title.trim(), url: normalizeProfileLinkUrl(edit.url) };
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
                <View style={{ width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brandSoft }}>
                  <Link2 size={21} color={t.color.brand} />
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>{l.title}</Txt>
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
          <Field label="Name" value={edit.title} onChangeText={(title) => setEdit((e) => ({ ...e, title }))} placeholder="My shop" maxLength={MAX_PROFILE_LINK_TITLE} />
          <Field label="Web address" value={edit.url} onChangeText={(url) => setEdit((e) => ({ ...e, url }))} placeholder="myshop.in" autoCapitalize="none" autoCorrect={false} keyboardType="url" error={problem} />
          <Button label="Save" onPress={save} loading={saving} disabled={saving || !edit.title.trim() || !edit.url.trim()} />
          {edit.at === null ? null : <Button label="Remove" variant="ghost" onPress={remove} disabled={saving} />}
        </View>
      </Sheet>
    </View>
  );
}
