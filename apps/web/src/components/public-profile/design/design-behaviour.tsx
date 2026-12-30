'use client';

/**
 * The little a design needs scripts for: its two tabs, Share and link counting.
 * The page is complete without it; this only adds the controls.
 */
import { useEffect } from 'react';
import { toast } from 'sonner';
import { useLinkClick } from '@/lib/hooks/use-link-click';

export function DesignBehaviour({ username, profileUrl }: { username: string | null; profileUrl: string }) {
  // Null for the owner: their own taps are not counted.
  const count = useLinkClick(username);

  useEffect(() => {
    const root = document.getElementById('ipd');
    if (!root) return;
    const tabs = root.querySelector<HTMLElement>('[data-tabs]');
    const share = root.querySelector<HTMLElement>('[data-share]');
    const show = (name: string) => {
      root.querySelectorAll<HTMLElement>('[data-pane]').forEach((pane) => {
        pane.hidden = pane.dataset.pane !== name;
      });
      tabs?.querySelectorAll<HTMLElement>('[data-tab]').forEach((tab) => {
        const on = tab.dataset.tab === name;
        tab.classList.toggle('on', on);
        tab.setAttribute('aria-selected', String(on));
      });
    };
    if (tabs) {
      tabs.hidden = false;
      show('work');
    }
    if (share) share.hidden = false;

    const onClick = async (event: MouseEvent) => {
      const target = event.target as Element;
      const tab = target.closest<HTMLElement>('[data-tab]');
      if (tab?.dataset.tab) return show(tab.dataset.tab);
      if (target.closest('[data-share]')) {
        try {
          if (navigator.share) return await navigator.share({ url: profileUrl });
          await navigator.clipboard.writeText(profileUrl);
          toast.success('Link copied');
        } catch (err) {
          // Closing the share sheet is not a failure.
          if ((err as Error).name !== 'AbortError') toast.error(`Couldn't share. The link is ${profileUrl.replace(/^https?:\/\//, '')}`);
        }
        return;
      }
      const link = target.closest<HTMLElement>('[data-count]');
      if (link?.dataset.count) count(link.dataset.count as Parameters<typeof count>[0]);
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  }, [count, profileUrl]);

  return null;
}
