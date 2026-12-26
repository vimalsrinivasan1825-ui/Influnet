/**
 * Typography primitive. Every piece of text in the app goes through this so
 * the scale stays honest — no ad-hoc fontSize values scattered across screens.
 */
import { StyleSheet, Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';
import { useTheme } from '@/lib/theme';
import { withFont } from '@/lib/fonts';

type Variant = keyof ReturnType<typeof useTheme>['typography'];
type Tone = 'default' | 'soft' | 'muted' | 'brand' | 'ok' | 'warn' | 'danger' | 'inverse';

/** Cap on the OS font-size setting. Accessibility still works up to this. */
export const MAX_FONT_SCALE = 1.15;

/**
 * A size drawn for a 390-wide phone, on this one. Headings give up the most and
 * reading text almost nothing: a headline that wraps to a third line is what
 * pushes a button off a small phone, while 13pt text is already as small as it
 * should get.
 */
export function fitText(style: TextStyle, scale: number): TextStyle {
  const { fontSize, lineHeight } = style;
  if (scale >= 1 || !fontSize) return style;
  const k = 1 - (1 - scale) * Math.min(1, Math.max(0, (fontSize - 13) / 11));
  return { ...style, fontSize: fontSize * k, ...(lineHeight ? { lineHeight: lineHeight * k } : null) };
}

export interface TxtProps extends RNTextProps {
  variant?: Variant;
  tone?: Tone;
  center?: boolean;
}

export function Txt({
  variant = 'body',
  tone = 'default',
  center,
  style,
  ...rest
}: TxtProps) {
  const t = useTheme();

  const toneColor: Record<Tone, string> = {
    default: t.color.content,
    soft: t.color.contentSoft,
    muted: t.color.contentMuted,
    brand: t.color.brand,
    ok: t.color.ok,
    warn: t.color.warn,
    danger: t.color.danger,
    inverse: t.color.white,
  };

  // Flattened so a fontWeight from any layer (variant, caller style) picks the
  // matching Plus Jakarta file — see lib/fonts.ts for why weights can't pass through.
  const resolved = withFont(fitText(
    StyleSheet.flatten([
      t.typography[variant] as TextStyle,
      { color: toneColor[tone] },
      center && { textAlign: 'center' },
      style,
    ]) as TextStyle,
    t.textScale,
  ));

  // The phone's own "font size" setting scales every Txt; uncapped, the same
  // screen reads very differently from phone to phone (and overflows on large
  // settings). 1.15x keeps text readable and the layout consistent.
  return <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} style={resolved} {...rest} />;
}

/**
 * Money and counts. Tabular figures so digits don't jitter when a number
 * updates in place, and tighter tracking because large numerals read loose.
 */
export function Numeral({ style, ...rest }: TxtProps) {
  return (
    <Txt
      variant="title1"
      style={[{ fontVariant: ['tabular-nums'], letterSpacing: -0.5 }, style]}
      {...rest}
    />
  );
}
