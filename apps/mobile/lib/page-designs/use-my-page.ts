/** The signed-in creator as the page designs need them, from what the app already loads. */
import { useMemo } from 'react';
import { endpoints } from '@/lib/api';
import { PROFILE_CACHE_KEY } from '@/lib/home-data';
import { useLevelUp } from '@/lib/level-up';
import { useFetch } from '@/lib/use-fetch';
import { usePortfolio } from '@/lib/use-portfolio';
import { personFromHome, type HomeForDesign } from './from-home';

export function useMyPage() {
  const levelUp = useLevelUp((s) => s.levelUp);
  const { data: home, error, refresh } = useFetch<HomeForDesign>(() => endpoints.home<HomeForDesign>(), { cacheKey: PROFILE_CACHE_KEY });
  const work = usePortfolio();
  const person = useMemo(() => (home && !work.loading ? personFromHome(home, levelUp, work.items) : null), [home, levelUp, work.items, work.loading]);
  return { person, error, refresh };
}
