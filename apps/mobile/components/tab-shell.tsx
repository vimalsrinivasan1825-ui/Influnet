/**
 * What a section shows before its first visit: its title and grey shapes. The four
 * sections behind Home are built as this, which is cheap and asks the server for
 * nothing. The real screen is built, and its data loaded, once it has slid in.
 */
import { startTransition, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useTheme } from '@/lib/theme';
import { AppHeader } from '@/components/app-header';

/** Just past the slide in tab-swipe.tsx. */
const AFTER_SLIDE = 270;

export function TabShell({ name, title, children }: { name: string; title: string; children: ReactNode }) {
  const focused = useIsFocused();
  const [open, setOpen] = useState(name === 'home');
  useEffect(() => {
    if (open || !focused) return;
    const timer = setTimeout(() => startTransition(() => setOpen(true)), AFTER_SLIDE);
    return () => clearTimeout(timer);
  }, [open, focused]);
  return open ? <>{children}</> : <Shell title={title} />;
}

function Shell({ title }: { title: string }) {
  const t = useTheme();
  const bar = (width: `${number}%`, height: number) => <View style={{ width, height, borderRadius: height / 2, backgroundColor: t.color.surfaceMuted }} />;
  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <AppHeader title={title} />
      <View accessibilityLabel={`Loading ${title}`} accessibilityRole="progressbar" style={{ paddingHorizontal: t.spacing.screen, gap: t.spacing.lg }}>
        <View style={{ height: 44, borderRadius: 22, backgroundColor: t.color.surfaceMuted }} />
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ borderRadius: t.radii.lg, borderWidth: 1, borderColor: t.color.hairline, padding: t.spacing.lg, gap: 12 }}>
            {bar('55%', 16)}
            {bar('80%', 12)}
            {bar('35%', 12)}
          </View>
        ))}
      </View>
    </View>
  );
}
