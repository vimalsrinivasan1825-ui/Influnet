import { useEffect, useState, useRef, type ReactNode, type RefObject } from 'react';
import { TextInput, View, Pressable, type TextInputProps, type ViewStyle } from 'react-native';
import { useInSheet } from './sheet';
import { SheetTextInput } from './sheet-text-input';
import { useTheme } from '@/lib/theme';
import { fontStyle } from '@/lib/fonts';
import { MAX_FONT_SCALE } from './text';
import { Txt } from './text';
import { useRevealFocusedInput } from './keyboard-avoider';
import { useV3Context } from '@/lib/v3-context';

export interface FieldProps extends TextInputProps {
  label?: string;
  /** Error text. Present means the field renders in its error state. */
  error?: string | null;
  /** Neutral helper line; hidden while an error is showing. */
  hint?: string | null;
  right?: ReactNode;
  /** Leading adornment — platform marks on the social fields, mostly. */
  left?: ReactNode;
  containerStyle?: ViewStyle;
  /** For a screen that puts the caret here itself. */
  inputRef?: RefObject<TextInput | null>;
}

export function Field({
  label,
  error,
  hint,
  right,
  left,
  containerStyle,
  style,
  multiline,
  autoFocus,
  onFocus,
  onBlur,
  inputRef: givenRef,
  ...rest
}: FieldProps) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  const ownRef = useRef<TextInput>(null);
  const inputRef = givenRef ?? ownRef;
  const revealFocusedInput = useRevealFocusedInput();
  // Is the caret at the end of the text? Only then does a new line push it down.
  const atEnd = useRef(true);
  const inSheet = useInSheet();
  const v3 = useV3Context();
  const dark = t.scheme === 'dark';
  // In a v3 step the picture is shown first; the field takes focus (and the
  // keyboard rises) about a second and a half later, unless the user taps first.
  useEffect(() => {
    if (!autoFocus) return;
    if (!v3) {
      inputRef.current?.focus();
      return;
    }
    const id = setTimeout(() => {
      // They may have tapped the next field by now: never pull them back.
      if (!TextInput.State.currentlyFocusedInput()) inputRef.current?.focus();
    }, 1500);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const v3c = { surface: dark ? '#15151D' : '#F6F6F9', bg: dark ? '#0B0B10' : '#FFFFFF', ink: dark ? '#F4F4F8' : '#0C0C12', ink2: dark ? '#A9A9BC' : '#5A5A6E', ink3: dark ? '#6E6E84' : '#9C9CB0', danger: '#D93636' };
  const Input = (inSheet ? SheetTextInput : TextInput) as typeof TextInput;

  const borderColor = error
    ? t.color.danger
    : v3
      ? focused
        ? v3c.ink
        : 'transparent'
      : focused
        ? t.color.content
        : t.color.hairline;

  return (
    <View style={[{ gap: v3?.compact ? 4 : 6 }, containerStyle]}>
      {label ? (
        <Txt variant="footnote" tone="muted" style={v3 ? { fontWeight: '600', fontSize: v3.compact ? 12.5 : 13.5, marginLeft: 4, color: focused ? v3c.ink : v3c.ink2 } : { fontWeight: '600' }}>
          {label}
        </Txt>
      ) : null}

      <View>
      {v3 && focused && !error ? (
        // Focus ring drawn as a rounded border just outside the field, so its corners
        // follow the field's own (radius 14 + 4 gap = 18).
        <View pointerEvents="none" style={{ position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderRadius: 18, borderWidth: 4, borderColor: v3.accent + '33' }} />
      ) : null}
      <Pressable
        onPress={() => inputRef.current?.focus()}
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          borderWidth: 1.5,
          borderColor,
          borderRadius: v3 ? 14 : 18,
          backgroundColor: v3 ? (focused ? v3c.bg : v3c.surface) : t.color.surfaceCard,
          paddingHorizontal: t.spacing.lg,
          // A focus ring the finger doesn't hide.
          ...(v3 && focused && !error ? { shadowColor: v3.accent, shadowOpacity: 0.22, shadowRadius: 5, shadowOffset: { width: 0, height: 0 }, elevation: 0 } : null),
          ...(!v3 && focused && !error ? { shadowColor: t.color.content, shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } } : null),
        }}
      >
        {left ? <View style={{ marginRight: t.spacing.sm }}>{left}</View> : null}
        <Input
          ref={inputRef}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={[
            {
              flex: 1,
              minHeight: multiline ? 96 : v3 ? (v3.compact ? 48 : 53) : 54,
              paddingVertical: multiline ? t.spacing.md : 0,
              color: t.color.content,
              fontSize: v3 ? 16 : 16.5,
              ...fontStyle(v3 ? '500' : '600'),
            },
            style,
          ]}
          placeholderTextColor={t.color.contentMuted}
          // The caret itself, and the highlight drawn behind selected text.
          // Android takes both from the system accent when unset, which against
          // a white field left nothing visible to aim with.
          cursorColor={v3 ? v3.accent : t.color.brand}
          selectionColor={t.color.brand}
          /**
           * The drag handle — Android's teardrop under the caret — is hidden.
           *
           * Tapping already puts the caret where you tapped, so the handle adds
           * a large coloured blob over the text in exchange for a second way to
           * do the same thing. Transparent rather than unset: leaving it out
           * falls back to the system accent, which differs by device and is the
           * very thing that made this invisible in the first place. Hidden is
           * not disabled — it still drags, it just isn't painted.
           */
          selectionHandleColor="transparent"
          onFocus={(e) => {
            setFocused(true);
            // Moving between two fields with the keyboard already up fires no
            // keyboard event, so the scroller would otherwise never learn that
            // the thing it needs to keep visible has changed. The delay lets
            // focus settle and any layout the field does on focus land first.
            revealFocusedInput(120);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          // A long answer grows as it is typed, and its last line would slide
          // under the keyboard.
          onSelectionChange={multiline ? (e) => { atEnd.current = e.nativeEvent.selection.end >= (rest.value?.length ?? 0) - 1; } : undefined}
          onContentSizeChange={multiline ? () => { if (inputRef.current?.isFocused() && atEnd.current) revealFocusedInput(60); } : undefined}
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
          {...rest}
        />
        {right ? <View style={{ marginLeft: t.spacing.sm }}>{right}</View> : null}
      </Pressable>
      </View>

      {error ? (
        <Txt variant="footnote" tone="danger">
          {error}
        </Txt>
      ) : hint && !v3?.compact ? (
        <Txt variant="footnote" tone="muted">
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}
