/**
 * Home's data cards: a big figure, one line about it, and a 3D object that says
 * what it is about. Each opens the full picture. A `wide` card takes the whole row
 * and may carry a chart; the rest are squares, two to a row, words at the top and
 * the object in the bottom corner.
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
  /** Said smaller beside the figure: "views", "active". */
  unit?: string;
  note: string;
  /** The 3D object, or something drawn in its place (the network logos). */
  art: ImageSourcePropType | ReactElement;
  wide?: boolean;
  /** Wide cards only. */
  chart?: ReactNode;
  onPress: () => void;
}

/**
 * One look for every card on Home: a quiet label, then a semibold figure with its
 * unit smaller beside it, then a muted line. Only the figure is heavy, so it is what
 * gets read first (owner, 2026-12-28: the old extra-bold figures shouted).
 */
export function CardWords({ label, figure, unit, note, size }: { label: string; figure: string; unit?: string; note?: string; size: number }) {
  const t = useTheme();
  return (
    <>
      <Txt variant="footnote" tone="soft" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontWeight: '500' }}>{label}</Txt>
      <Txt
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        style={{ marginTop: 3, fontSize: size, lineHeight: size + 7, fontWeight: '600', letterSpacing: -0.5, fontVariant: ['tabular-nums'] }}
      >
        {figure}
        {unit ? <Txt style={{ fontSize: 14, fontWeight: '500', letterSpacing: 0, color: t.color.contentSoft }}>{` ${unit}`}</Txt> : null}
      </Txt>
      {note ? <Txt variant="footnote" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ marginTop: 1 }}>{note}</Txt> : null}
    </>
  );
}

function DataTile({ tile }: { tile: Tile }) {
  const t = useTheme();
  const wide = !!tile.wide;
  // The figure comes first: on a narrow phone the picture gives way to it.
  const small = useWindowDimensions().width < 350;
  const art = small ? 80 : 100;
  const size = wide ? (small ? 29 : 32) : small ? 23 : 25;
  const picture = (style: object) =>
    isValidElement(tile.art) ? tile.art
      : <Image source={tile.art as ImageSourcePropType} contentFit="contain" contentPosition={wide ? 'center' : 'bottom right'} accessible={false} style={style} />;
  const words = <CardWords label={tile.label} figure={tile.figure} unit={tile.unit} note={tile.note} size={size} />;
  return (
    <PressableScale
      onPress={tile.onPress}
      accessibilityRole="button"
      accessibilityLabel={`${tile.label}: ${tile.figure}${tile.unit ? ` ${tile.unit}` : ''}. ${tile.note}`}
      style={{ flex: 1 }}
    >
      <View style={[{ padding: small ? 14 : wide ? 18 : 16, aspectRatio: wide ? undefined : 1, borderRadius: t.radii.xl, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
        {wide ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <View style={{ flex: 1 }}>
              {words}
              {tile.chart ? <View style={{ marginTop: 16 }}>{tile.chart}</View> : null}
            </View>
            {picture({ width: art, height: art })}
          </View>
        ) : (
          <>
            {words}
            {/* Takes what the words leave, so nothing is pushed out of the card. It sits in
                the corner across from the words, not floating in the middle. */}
            <View style={{ flex: 1, minHeight: 0, marginTop: 6, alignItems: 'flex-end', justifyContent: 'flex-end' }}>
              {picture({ width: 64, height: '100%', maxHeight: 64 })}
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
    <View style={{ height: CHART, flexDirection: 'row', alignItems: 'flex-end', gap: 7 }}>
      {values.map((v, i) => (
        <View key={i} style={{ flex: 1, height: v > 0 ? Math.max((v / max) * CHART, 6) : 4, borderRadius: 4, backgroundColor: i === values.length - 1 ? color : t.color.hairlineStrong }} />
      ))}
    </View>
  );
}
