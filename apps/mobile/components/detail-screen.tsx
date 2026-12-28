/**
 * A pushed screen that opens on its picture: the subject's object, full width,
 * fading into the white page, with round buttons over it. The buttons stay put
 * while the page scrolls and gain a white bar once the picture is behind them.
 */
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ChevronLeft } from 'lucide-react-native';
import { tileShadow, useTheme } from '@/lib/theme';
import { TILE_BG } from '@/lib/topic-art';
import { ScreenScroll, Txt } from '@/components/ui';

const HERO = 250;
const BUTTON = 44;

export function RoundButton({
  label,
  onPress,
  disabled,
  children,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        width: BUTTON,
        height: BUTTON,
        borderRadius: BUTTON / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: t.color.surfaceCard,
        borderWidth: 1,
        borderColor: t.color.hairline,
        opacity: pressed || disabled ? 0.6 : 1,
      })}
    >
      {children}
    </Pressable>
  );
}

export function DetailScreen({
  art,
  hero,
  title,
  actions,
  footer,
  refreshing,
  onRefresh,
  children,
}: {
  /** Omit while loading: the ground is drawn without an object. */
  art?: ImageSourcePropType;
  /** Drawn on the ground in place of the object: someone's photo or logo. */
  hero?: ReactNode;
  /** Shown in the bar once the picture has scrolled away. */
  title?: string;
  actions?: ReactNode;
  footer?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [past, setPast] = useState(false);
  const height = HERO + insets.top;

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll
        padded={false}
        refreshing={refreshing}
        onRefresh={onRefresh}
        onScroll={(e) => {
          const next = e.nativeEvent.contentOffset.y > HERO - BUTTON;
          if (next !== past) setPast(next);
        }}
      >
        <View style={{ height, backgroundColor: TILE_BG, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top }}>
          {art ? <Image source={art} contentFit="contain" accessible={false} style={{ width: 196, height: 196 }} /> : null}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: height - 70 }]}>
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="heroFade" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={t.color.surfaceCard} stopOpacity={0} />
                  <Stop offset="1" stopColor={t.color.surfaceCard} stopOpacity={1} />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#heroFade)" />
            </Svg>
          </View>
          {hero}
        </View>
        <View style={{ paddingHorizontal: t.spacing.screen, gap: t.spacing['2xl'] }}>{children}</View>
      </ScreenScroll>

      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          paddingTop: insets.top + 6,
          paddingBottom: 8,
          paddingHorizontal: 16,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          backgroundColor: past ? t.color.surfaceCard : 'transparent',
          borderBottomWidth: 1,
          borderBottomColor: past ? t.color.hairline : 'transparent',
        }}
      >
        <RoundButton label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}>
          <ChevronLeft size={22} color={t.color.content} />
        </RoundButton>
        <View pointerEvents="none" style={{ flex: 1 }}>
          {past && title ? (
            <Txt variant="title3" center numberOfLines={1}>
              {title}
            </Txt>
          ) : null}
        </View>
        {actions ?? <View style={{ width: BUTTON }} />}
      </View>

      {footer}
    </View>
  );
}

/** A picture banner inside a page: the object on its ground, rounded. */
export function ArtBanner({ art, height = 168, children }: { art: ImageSourcePropType; height?: number; children?: ReactNode }) {
  return (
    <View style={{ height, borderRadius: 26, backgroundColor: TILE_BG, alignItems: 'center', justifyContent: 'center' }}>
      <Image source={art} contentFit="contain" accessible={false} style={{ width: height * 0.76, height: height * 0.76 }} />
      {children}
    </View>
  );
}

/** Label left, value right, one hairline between rows. */
export function FactList({ rows }: { rows: { label: string; value: string }[] }) {
  const t = useTheme();
  return (
    <View style={[{ borderRadius: 24, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
      {rows.map((r, i) => (
        <View
          key={r.label}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: t.spacing.lg,
            paddingHorizontal: t.spacing.lg,
            paddingVertical: 15,
            borderTopWidth: i ? 1 : 0,
            borderTopColor: t.color.hairline,
          }}
        >
          <Txt variant="footnote" tone="muted">
            {r.label}
          </Txt>
          <Txt variant="callout" style={{ flexShrink: 1, fontWeight: '600', textAlign: 'right' }}>
            {r.value}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** Two or three headline facts side by side. */
export function FactTiles({ tiles }: { tiles: { label: string; value: string; wide?: boolean }[] }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {tiles.map((f) => (
        <View key={f.label} style={[{ flex: f.wide ? 1.35 : 1, borderRadius: 20, backgroundColor: t.color.surfaceCard, paddingHorizontal: 14, paddingVertical: 13, gap: 3 }, tileShadow()]}>
          <Txt variant="caption" tone="muted">
            {f.label}
          </Txt>
          <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', letterSpacing: -0.2 }}>
            {f.value}
          </Txt>
        </View>
      ))}
    </View>
  );
}
