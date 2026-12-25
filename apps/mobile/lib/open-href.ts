/**
 * Open a screen from anywhere.
 *
 * A tab opened from a screen that sits over the tabs (Notifications, a level
 * card, a guide) must go BACK to the tabs that are already there. A plain push
 * would stack a second copy of the whole tab bar on top of them.
 */
import { useCallback } from 'react';
import { useRouter, useSegments, type Href } from 'expo-router';

const TABS = new Set(['/home', '/campaigns', '/requests', '/messages', '/projects']);

export function useOpenHref() {
  const router = useRouter();
  const inTabs = (useSegments() as string[])[0] === '(tabs)';
  return useCallback(
    (href: Href) => {
      const isTab = typeof href === 'string' && TABS.has(href.replace('/(tabs)', ''));
      if (isTab && !inTabs) router.dismissTo(href);
      else router.push(href);
    },
    [router, inTabs],
  );
}
