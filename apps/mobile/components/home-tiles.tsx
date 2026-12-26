/**
 * Home's four data cards: a figure, one line about it and its shape. Each opens
 * the full picture. A brand-new account gets four places to start instead,
 * because four zeros tell nobody what to do.
 */
import { Fragment, type ReactNode } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import type { ImageSourcePropType } from 'react-native';
import { useTheme } from '@/lib/theme';
import { FlatIcon, type FlatIconName } from '@/components/flat-icon';
import { PlatformMark } from '@/components/platform-mark';
import { PressableScale, Sparkline, Txt } from '@/components/ui';

export interface Tile {
  key: string;
  label: string;
  figure: string;
  note: string;
  icon?: FlatIconName;
  /** A picture in the corner, for a card with nothing to draw. */
  art?: ImageSourcePropType;
  chart?: ReactNode;
  onPress: () => void;
}

function DataTile({ tile }: { tile: Tile }) {
  const t = useTheme();
  return (
    <PressableScale
      onPress={tile.onPress}
      accessibilityRole="button"
      accessibilityLabel={`${tile.label}: ${tile.figure}. ${tile.note}`}
      style={{ flex: 1 }}
    >
      <View style={[{ flex: 1, minHeight: 124, padding: 14, gap: 1, borderRadius: 24, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 24 }}>
          <Txt variant="caption" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flex: 1 }}>{tile.label}</Txt>
          {tile.icon ? <FlatIcon name={tile.icon} size={24} /> : null}
        </View>
        <Txt variant="title2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={{ fontVariant: ['tabular-nums'] }}>{tile.figure}</Txt>
        <Txt variant="footnote" tone="muted" numberOfLines={tile.art ? 2 : 1} style={tile.art ? { paddingRight: 46 } : undefined}>{tile.note}</Txt>
        {tile.chart ? <View style={{ marginTop: 'auto', paddingTop: 8 }}>{tile.chart}</View> : null}
        {tile.art ? <Image source={tile.art} contentFit="contain" accessible={false} style={{ position: 'absolute', right: 12, bottom: 11, width: 48, height: 48 }} /> : null}
      </View>
    </PressableScale>
  );
}

export function HomeTiles({ tiles }: { tiles: Tile[] }) {
  const rows = [tiles.slice(0, 2), tiles.slice(2, 4)].filter((r) => r.length > 0);
  return (
    <View style={{ gap: 12 }}>
      {rows.map((row) => (
        <View key={row[0].key} style={{ flexDirection: 'row', gap: 12 }}>
          {row.map((tile) => <DataTile key={tile.key} tile={tile} />)}
        </View>
      ))}
    </View>
  );
}

const CHART = 26;

/** Months of money: the current one in the accent. */
export function TileBars({ values }: { values: number[] }) {
  const t = useTheme();
  const max = Math.max(...values, 0);
  if (max <= 0) return null;
  return (
    <View style={{ height: CHART, flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
      {values.map((v, i) => (
        <View key={i} style={{ flex: 1, height: v > 0 ? Math.max((v / max) * CHART, 5) : 3, borderRadius: 4, backgroundColor: i === values.length - 1 ? t.color.brand : t.color.hairlineStrong }} />
      ))}
    </View>
  );
}

/** Shares of a whole. Pink, ink, then grey; an empty part is not drawn. */
export function TileShares({ parts, networks = [] }: { parts: number[]; networks?: string[] }) {
  const t = useTheme();
  const colors = [t.color.brand, t.color.content, t.color.hairlineStrong];
  if (!parts.some((p) => p > 0)) return null;
  return (
    <View style={{ height: 20, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {networks.slice(0, 2).map((n) => <PlatformMark key={n} platform={n} size={20} />)}
      <View style={{ flex: 1, height: 8, flexDirection: 'row', gap: 3 }}>
        {parts.map((p, i) => (p > 0 ? <View key={i} style={{ flex: p, minWidth: 5, borderRadius: 4, backgroundColor: colors[i] ?? colors[2] }} /> : <Fragment key={i} />))}
      </View>
    </View>
  );
}

export function TileLine({ values }: { values: number[] }) {
  const t = useTheme();
  return <Sparkline data={values} color={t.color.brand} height={CHART} />;
}
