/** The creator's own past work. Profile shows the first few; /portfolio shows all. */
import { Alert } from 'react-native';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache, useFetch } from '@/lib/use-fetch';
import type { PortfolioItem } from '@/components/portfolio-grid';

export function usePortfolio() {
  const { data, loading, error, refreshing, refresh, revalidate, setData } = useFetch<{ items: PortfolioItem[] }>(
    () => endpoints.listPortfolio<{ items: PortfolioItem[] }>(),
    { cacheKey: 'portfolio' },
  );

  /** Removes a manual entry. Platform-derived cards have no row to delete. */
  async function remove(item: PortfolioItem) {
    setData((prev) => (prev ? { items: prev.items.filter((i) => i.id !== item.id) } : prev));
    const res = await endpoints.deletePortfolioItem(item.id);
    if (!res.ok) Alert.alert('Could not delete that', res.error ?? undefined);
    revalidate();
  }

  /** Shows or hides an entry at once, and puts it back only if the save fails. */
  async function setVisible(item: PortfolioItem, next: boolean) {
    const put = (is_visible: boolean | undefined) =>
      setData((prev) => (prev ? { items: prev.items.map((i) => (i.id === item.id ? { ...i, is_visible } : i)) } : prev));
    put(next);
    const res = await endpoints.setPortfolioItemVisible(item.id, next);
    if (!res.ok) {
      put(item.is_visible);
      Alert.alert('Could not update that item', res.error ?? undefined);
      return;
    }
    invalidateFetchCache('portfolio');
  }

  return { items: data?.items ?? [], loading: loading && !data, error, refreshing, refresh, remove, setVisible };
}
