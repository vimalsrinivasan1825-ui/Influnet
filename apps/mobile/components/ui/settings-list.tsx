/**
 * Settings, the way this phone draws them.
 *
 * iPhone: white rounded groups, a coloured square per row, the state at the
 * right. Android: each row its own slab, a round tinted icon, and the state as
 * a line under the title. Same rows, same words, one `platform` check each.
 */
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from './text';
import { ToggleMark, useToggle, type SaveToggle } from './toggle';

const IOS = Platform.OS === 'ios';

/** Icon colours, one per kind of thing, so a row is found by colour. */
export const SETTING_TINT = {
  pink: '#D90B7C',
  purple: '#7D4FD8',
  blue: '#1F75E8',
  green: '#23934A',
  orange: '#E0700A',
  teal: '#0A8798',
  red: '#E0352B',
  gold: '#B98400',
  grey: '#6F6F78',
} as const;

function Tile({ icon: Icon, tint }: { icon: LucideIcon; tint: string }) {
  const size = IOS ? 30 : 40;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: IOS ? 8 : 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: IOS ? tint : `${tint}22`,
      }}
    >
      <Icon size={IOS ? 18 : 20} color={IOS ? '#ffffff' : tint} />
    </View>
  );
}

/** Rows of one kind. False and null children are skipped, so rows can be conditional. */
export function SettingsGroup({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const t = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  if (rows.length === 0) return null;
  return (
    <View style={{ paddingTop: title ? 10 : 0 }}>
      {title ? (
        <Txt
          variant="footnote"
          accessibilityRole="header"
          style={{ fontWeight: '700', color: IOS ? t.color.contentMuted : t.color.brand, paddingHorizontal: 16, paddingBottom: 8 }}
        >
          {title}
        </Txt>
      ) : null}
      <View style={{ borderRadius: 24, overflow: 'hidden', gap: IOS ? 0 : 2, backgroundColor: IOS ? t.color.surfaceCard : 'transparent' }}>
        {rows.map((row, i) => (
          <Fragment key={i}>
            {IOS && i > 0 ? <View style={{ height: 1, marginLeft: 60, marginRight: 16, backgroundColor: t.color.hairline }} /> : null}
            <View style={IOS ? undefined : { borderRadius: 5, overflow: 'hidden' }}>{row}</View>
          </Fragment>
        ))}
      </View>
      {footer ? (
        <Txt variant="footnote" tone="muted" style={{ paddingHorizontal: 16, paddingTop: 8 }}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

function RowBody({ icon, tint, title, detail, danger, right }: {
  icon: LucideIcon;
  tint: string;
  title: string;
  detail?: string | null;
  danger?: boolean;
  right?: ReactNode;
}) {
  const t = useTheme();
  return (
    <>
      <Tile icon={icon} tint={danger ? SETTING_TINT.red : tint} />
      <View style={{ flex: 1, gap: 1 }}>
        <Txt variant="bodyStrong" style={danger ? { color: t.color.danger } : undefined}>{title}</Txt>
        {detail ? <Txt variant="footnote" tone="muted">{detail}</Txt> : null}
      </View>
      {right}
    </>
  );
}

const rowStyle = (card: string, held: string, pressed: boolean, tall: boolean) => ({
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  gap: IOS ? 14 : 16,
  paddingHorizontal: 16,
  paddingVertical: IOS ? (tall ? 10 : 8) : 12,
  minHeight: IOS ? 52 : 70,
  backgroundColor: pressed ? held : card,
});

export function SettingsRow({ icon, tint = SETTING_TINT.grey, title, hint, value, danger, action, busy, onPress }: {
  icon: LucideIcon;
  tint?: string;
  title: string;
  /** What is behind the row. Android shows it under the title; iPhone leaves it out. */
  hint?: string;
  /** Its state now, such as "On". At the right on iPhone, in place of the hint on Android. */
  value?: string | null;
  danger?: boolean;
  /** It does something here instead of opening a screen, so no arrow. */
  action?: boolean;
  busy?: boolean;
  onPress?: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress || busy}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[title, value ?? hint].filter(Boolean).join('. ')}
      style={({ pressed }) => rowStyle(t.color.surfaceCard, t.color.surfaceMuted, pressed, false)}
    >
      <RowBody
        icon={icon}
        tint={tint}
        title={title}
        danger={danger}
        detail={IOS ? null : value ?? hint}
        right={
          busy ? (
            <ActivityIndicator size="small" color={t.color.contentMuted} />
          ) : IOS ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
              {value ? <Txt variant="body" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>{value}</Txt> : null}
              {onPress && !danger && !action ? <ChevronRight size={18} color={t.color.contentMuted} /> : null}
            </View>
          ) : null
        }
      />
    </Pressable>
  );
}

/** A setting you switch. The whole row is the button, not only the switch. */
export function SettingsToggle({ icon, tint = SETTING_TINT.grey, title, hint, value, disabled, onSave }: {
  icon: LucideIcon;
  tint?: string;
  title: string;
  hint?: string;
  value: boolean;
  /** Only while its real state is still loading. */
  disabled?: boolean;
  onSave: SaveToggle;
}) {
  const t = useTheme();
  const { on, flip } = useToggle(value, onSave);
  return (
    <Pressable
      onPress={() => void flip(!on)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled }}
      accessibilityLabel={title}
      accessibilityHint={hint}
      style={({ pressed }) => rowStyle(t.color.surfaceCard, t.color.surfaceMuted, pressed, true)}
    >
      <RowBody
        icon={icon}
        tint={tint}
        title={title}
        detail={hint}
        right={
          <View pointerEvents={disabled ? 'none' : 'auto'} style={{ opacity: disabled ? 0.4 : 1 }}>
            <ToggleMark on={on} onFlip={(next) => void flip(next)} label={title} />
          </View>
        }
      />
    </Pressable>
  );
}
