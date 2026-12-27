import {
  ActivityIndicator,
  Pressable,
  View,
  type PressableProps,
  type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/lib/theme';
import { Txt } from './text';

type Variant = 'primary' | 'brand' | 'secondary' | 'ghost' | 'danger';
type Size = 'md' | 'lg';

export interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  /** Full-width by default — the usual mobile case. */
  inline?: boolean;
  icon?: React.ReactNode;
  /**
   * Which side the icon sits on. Left by default, which is right for icons
   * that CLASSIFY the action (a trash can, a plus). Right is for icons that
   * describe its DIRECTION — an arrow means "and then you go there", and an
   * arrow before the label points back at the screen you are already on.
   */
  iconPosition?: 'left' | 'right';
  /** For a button on a coloured card, where the variant's own ink does not fit. */
  labelColor?: string;
  style?: ViewStyle;
  /** Fires a light tap on press. On for primary actions, off for list rows. */
  haptic?: boolean;
}

export function Button({
  label,
  variant = 'primary',
  size = 'lg',
  loading,
  inline,
  icon,
  iconPosition = 'left',
  labelColor,
  style,
  haptic = true,
  disabled,
  onPress,
  ...rest
}: ButtonProps) {
  const t = useTheme();
  const isDisabled = disabled || loading;

  // v2: the everyday action is ink; pink is saved for the one action per
  // screen that moves a deal forward (`brand`).
  const bg: Record<Variant, string> = {
    primary: t.color.content,
    brand: t.color.brand,
    secondary: t.color.surfaceCard,
    ghost: 'transparent',
    danger: t.color.danger,
  };
  const fg: Record<Variant, string> = {
    // The page colour, not white: ink-on-light in light mode, and dark text
    // on the near-white button in dark mode.
    primary: t.color.surfaceCard,
    brand: t.color.white,
    secondary: t.color.content,
    ghost: t.color.brand,
    danger: t.color.white,
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      onPress={(e) => {
        if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress?.(e);
      }}
      style={({ pressed }) => [
        {
          // At least this tall. A long label on a narrow phone takes a second line
          // and the button grows round it, instead of the words spilling out.
          minHeight: size === 'lg' ? 56 : 44,
          paddingVertical: 6,
          borderRadius: t.radii.pill,
          paddingHorizontal: t.spacing.xl,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: t.spacing.sm,
          backgroundColor: bg[variant],
          alignSelf: inline ? 'flex-start' : 'stretch',
          borderWidth: variant === 'secondary' ? 1.5 : 0,
          borderColor: t.color.hairlineStrong,
          opacity: isDisabled ? 0.45 : pressed ? 0.85 : 1,
          // Scale rather than a hover state — the finger covers the button, so
          // the feedback has to be visible around the edges.
          transform: [{ scale: pressed && !isDisabled ? 0.985 : 1 }],
        },
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={labelColor ?? fg[variant]} size="small" />
      ) : (
        <>
          {icon && iconPosition === 'left' ? <View>{icon}</View> : null}
          <Txt variant="bodyStrong" center numberOfLines={2} style={{ color: labelColor ?? fg[variant], flexShrink: 1 }}>
            {label}
          </Txt>
          {icon && iconPosition === 'right' ? <View>{icon}</View> : null}
        </>
      )}
    </Pressable>
  );
}
