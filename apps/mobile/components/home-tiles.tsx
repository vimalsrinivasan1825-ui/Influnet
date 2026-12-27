/**
 * Home's data cards: a big figure, one line about it, and a 3D object that says
 * what it is about. Each opens the full picture. A `wide` card takes the whole row
 * and may carry a chart; the rest are squares, two to a row, words at the top and
 * the object centred at the bottom.
 */
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '@/lib/theme';
import { PressableScale, Txt } from '@/components/ui';

export interface Tile {
  key: string;
  label: string;
  figure: string;
  note: string;
  /** The 3D object, or something drawn in its place (the network logos). */
  art: ImageSourcePropType | ReactElement;
  wide?: boolean;
  /** Wide cards only. */
  chart?: ReactNode;
  onPress: () => void;
}

function DataTile({ tile }: { tile: Tile }) {
  const t = useTheme();
  const wide = !!tile.wide;
  // The figure comes first: on a narrow phone the picture gives way to it.
  const small = useWindowDimensions().width < 350;
  const art = small ? 88 : 124;
  const size = wide ? (small ? 36 : 40) : small ? 25 : 28;
  const picture = (style: object) =>
    isValidElement(tile.art) ? tile.art
      : <Image source={tile.art as ImageSourcePropType} contentFit="contain" contentPosition={wide ? 'center' : 'bottom'} accessible={false} style={style} />;
  const words = (
    <>
      <Txt variant={wide ? 'callout' : 'footnote'} tone="soft" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ fontWeight: '700' }}>{tile.label}</Txt>
      <Txt
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.55}
        style={{ fontSize: size, lineHeight: size + 6, fontWeight: '800', letterSpacing: wide ? -1.4 : -0.9, fontVariant: ['tabular-nums'] }}
      >
        {tile.figure}
      </Txt>
      <Txt variant="footnote" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{tile.note}</Txt>
    </>
  );
  return (
    <PressableScale
      onPress={tile.onPress}
      accessibilityRole="button"
      accessibilityLabel={`${tile.label}: ${tile.figure}. ${tile.note}`}
      style={{ flex: 1 }}
    >
      <View style={[{ padding: wide ? 18 : small ? 12 : 15, aspectRatio: wide ? undefined : 1, borderRadius: t.radii.xl, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
        {wide ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1, gap: 1 }}>
              {words}
              {tile.chart ? <View style={{ marginTop: 14 }}>{tile.chart}</View> : null}
            </View>
            {picture({ width: art, height: art, marginRight: -4 })}
          </View>
        ) : (
          <>
            {words}
            {/* Takes what the words leave, so nothing is pushed out of the square. */}
            <View style={{ flex: 1, minHeight: 0, marginTop: 6, alignItems: 'center', justifyContent: 'flex-end' }}>
              {picture({ width: 68, height: '100%', maxHeight: 68 })}
            </View>
          </>
        )}
      </View>
    </PressableScale>
  );
}

export function HomeTiles({ tiles }: { tiles: Tile[] }) {
  // Wide cards take a row each; the rest pair up in the order they come.
  const rows: Tile[][] = [];
  for (const tile of tiles) {
    const last = rows[rows.length - 1];
    if (!tile.wide && last?.length === 1 && !last[0].wide) last.push(tile);
    else rows.push([tile]);
  }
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

const CHART = 30;

/** Months of money: the current one in colour. */
export function TileBars({ values, color }: { values: number[]; color: string }) {
  const t = useTheme();
  const max = Math.max(...values, 0);
  if (max <= 0) return null;
  return (
    <View style={{ height: CHART, flexDirection: 'row', alignItems: 'flex-end', gap: 5 }}>
      {values.map((v, i) => (
        <View key={i} style={{ flex: 1, height: v > 0 ? Math.max((v / max) * CHART, 6) : 4, borderRadius: 5, backgroundColor: i === values.length - 1 ? color : t.color.hairlineStrong }} />
      ))}
    </View>
  );
}
