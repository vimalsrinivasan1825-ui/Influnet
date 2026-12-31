/**
 * Inzu on Home: standing on the tab bar. He says hello once, sneaks in for a look when the
 * page is left alone, offers help once, then sleeps. Gone while the bar is hidden or
 * something covers the page. The talk in the middle is components/today-card.tsx.
 */
import { useContext, useState } from 'react';
import { BottomTabBarHeightContext } from 'expo-router/js-tabs';
import { useIntro } from '@/lib/intro';
import { useInzu, type InzuCue, type InzuOption } from '@/lib/inzu';
import { usePopupBusy } from '@/lib/popup-busy';
import { useTabBarVisibility } from '@/lib/tab-bar-visibility';
import { useSideMenu } from '@/lib/use-side-menu';
import { useGuides } from '@/components/guides/use-guides';
import { InzuLife } from '@/components/inzu';

/** From the top of the bar's own box to the pill he stands on. */
const LIP = 11;

export function InzuHome({ ready, focused, greeting, name, help }: {
  /** Home has loaded and nothing is about to be said in the middle. */
  ready: boolean;
  focused: boolean;
  greeting: string;
  name: string | null;
  help: InzuOption[];
}) {
  const bar = useContext(BottomTabBarHeightContext) ?? 0;
  const shown = useTabBarVisibility((s) => s.shown);
  const busy = usePopupBusy((s) => s.open > 0 || s.asking);
  const menu = useSideMenu((s) => s.shown);
  const guide = useGuides((s) => !!s.openId);
  const intro = useIntro((s) => s.playing);
  const pill = useInzu((s) => s.pill);
  // Decided once: "Good evening" does not turn into a second hello at night.
  const [hello] = useState<InzuCue>(() => ({ key: 'hello', mood: 'hello', say: name ? `${greeting}, ${name}!` : `${greeting}!` }));
  const offer: InzuCue = { key: 'help', mood: 'chat', say: 'Need a hand?', options: help };
  return <InzuLife cue={ready ? hello : null} help={offer} bottom={bar - LIP} size={118} away={!ready || !focused || !shown || busy || menu || guide || intro || pill} />;
}
