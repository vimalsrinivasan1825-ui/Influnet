/** The signed-in creator's designs and their own data to preview them with, from the server. */
import { useCallback, useEffect, useMemo } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { endpoints } from '@/lib/api';
import { refreshLevelUp } from '@/lib/level-up';
import { useFetch } from '@/lib/use-fetch';
import type { DesignKind } from '@influnet/core/page-designs';
import { TOPIC_DESIGNS } from './catalog';
import { useDesigns, type DesignsAnswer } from './store';

export function useMyPage() {
  const router = useRouter();
  const { data: page, error, refresh } = useFetch<DesignsAnswer>(() => endpoints.pageDesigns<DesignsAnswer>(true), { cacheKey: 'page-designs' });
  useEffect(() => { if (page) useDesigns.setState({ open: page.enabled }); }, [page]);

  const offered = useCallback((id: DesignKind) => {
    const d = page?.designs?.find((x) => x.key === id);
    return d?.available && (d.owned || (d.stars === 0 && (!d.niche || page?.profile_done))) ? d : null;
  }, [page]);
  /** For their topic, and theirs once the profile is filled in. */
  const waiting = useCallback((id: DesignKind) => {
    const d = page?.designs?.find((x) => x.key === id);
    return !!d?.available && !!d.niche && !d.owned && !page?.profile_done;
  }, [page]);
  /** The designs for their topics. Everyone else's are not in the answer. */
  const topics = useMemo(() => TOPIC_DESIGNS.filter((d) => page?.designs?.some((x) => x.key === d.id && x.available)), [page]);
  /** Open, not theirs yet, and what it costs. */
  const price = useCallback((id: DesignKind) => {
    const d = page?.designs?.find((x) => x.key === id);
    return d?.available && d.stars && !d.owned ? d.stars : null;
  }, [page]);
  const left = page?.stars?.left ?? 0;
  /** What visitors see now. A choice counts only while the page can draw it. */
  const on = page?.instagram_verified && page.photo && page.active && offered(page.active) ? page.active : null;

  /** Puts a design on the public page, or takes it off. True when it was done. */
  const put = useCallback(async (design: DesignKind | null) => {
    const res = await endpoints.setPageDesign(design);
    refresh();
    if (res.ok) return true;
    const reason = (res.payload as { reason?: string } | null)?.reason;
    const fix = reason === 'verify_instagram' ? { text: 'Verify', onPress: () => router.push('/verification') }
      : reason === 'finish_profile' ? { text: 'Finish profile', onPress: () => router.push('/page-designs') }
      : reason === 'add_photo' ? { text: 'Add photo', onPress: () => router.push('/edit-profile') }
      : null;
    Alert.alert('Your page did not change', res.error ?? 'Please try again.', fix ? [{ text: 'Not now', style: 'cancel' }, fix] : undefined);
    return false;
  }, [refresh, router]);

  /** Pays with stars, after they said yes. True when it is theirs. */
  const get = useCallback(async (design: DesignKind, stars: number) => {
    const res = await endpoints.getPageDesign(design, stars);
    refresh();
    if (res.ok) { void refreshLevelUp(); return true; }
    const reason = (res.payload as { reason?: string } | null)?.reason;
    Alert.alert('You did not get it', `${res.error ?? 'Please try again.'}${reason ? '' : ' No stars were used.'}`,
      reason === 'verify_instagram' ? [{ text: 'Not now', style: 'cancel' }, { text: 'Verify', onPress: () => router.push('/verification') }]
        : reason === 'add_photo' ? [{ text: 'Not now', style: 'cancel' }, { text: 'Add photo', onPress: () => router.push('/edit-profile') }]
        : undefined);
    return false;
  }, [refresh, router]);

  return { page, left, price, get, person: page?.person ?? null, on, offered, waiting, topics, put, error, refresh };
}
