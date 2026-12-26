/**
 * What a creator copies to prove an account is theirs: the ready-made bio text
 * with their link, and the link by itself. Two, because a Links or Website box
 * accepts only a web address; pasting the text there is refused.
 */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Check, Copy } from 'lucide-react-native';
import { BIO_LINE, bioText } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';

export function CopyForBio({ link, place = 'Instagram links', onCopied }: { link: string; place?: string; onCopied?: () => void }) {
  const t = useTheme();
  const [copied, setCopied] = useState<'text' | 'link' | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const shown = link.replace(/^https?:\/\//, '');
  const rows = [
    { key: 'text', label: 'For your bio: text and link', lines: [BIO_LINE, shown], value: bioText(link) },
    { key: 'link', label: `For your ${place}: link only`, lines: [shown], value: link },
  ] as const;

  return (
    <View style={{ gap: t.spacing.md }}>
      {rows.map((row) => {
        const done = copied === row.key;
        return (
          <View key={row.key} style={{ gap: 6 }}>
            <Txt variant="footnote" tone="soft">{row.label}</Txt>
            <Pressable
              disabled={!link}
              onPress={async () => {
                await Clipboard.setStringAsync(row.value);
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setCopied(row.key);
                onCopied?.();
              }}
              accessibilityRole="button"
              accessibilityLabel={`Copy. ${row.label}`}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.md,
                borderRadius: t.radii.md, borderWidth: 1, borderColor: t.color.hairlineStrong,
                backgroundColor: t.color.surfaceCard, opacity: pressed ? 0.6 : 1,
              })}
            >
              <View style={{ flex: 1 }}>
                {link ? (
                  row.lines.map((line) => <Txt key={line} variant="callout" numberOfLines={2}>{line}</Txt>)
                ) : (
                  <Txt variant="callout" tone="muted">Getting your link…</Txt>
                )}
              </View>
              {done ? <Check size={16} color={t.color.ok} /> : <Copy size={16} color={t.color.brand} />}
              <Txt variant="footnote" style={{ fontWeight: '700', color: done ? t.color.ok : t.color.brand }}>{done ? 'Copied' : 'Copy'}</Txt>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
