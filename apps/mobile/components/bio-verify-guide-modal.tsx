/**
 * "Watch how it works" for the ownership step of the long signup. The same guide as
 * app/verification-guide.tsx; there is no account yet, so the details are passed in.
 */
import { Modal, Pressable, View } from 'react-native';
import { Play, ShieldCheck, X } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';
import { VerifyGuide } from '@/components/verification/verify-guide';

export function BioVerifyGuideModal({
  visible,
  onClose,
  link,
  handle,
  name,
}: {
  visible: boolean;
  onClose: () => void;
  /** The full link the copy button copies. */
  link: string;
  handle: string;
  name: string;
}) {
  const t = useTheme();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
    >
      <View style={{ flex: 1, backgroundColor: t.color.surface }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.spacing.sm,
            paddingHorizontal: t.spacing.lg,
            paddingTop: t.spacing.lg,
            paddingBottom: t.spacing.md,
          }}
        >
          <ShieldCheck size={20} color={t.color.brand} />
          <Txt variant="bodyStrong" style={{ flex: 1 }}>
            How to verify your handle
          </Txt>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={10}
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: t.color.surfaceMuted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={18} color={t.color.contentSoft} />
          </Pressable>
        </View>

        {/* Only while open: it draws all the time it exists. */}
        <View style={{ flex: 1, paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm }}>
          {visible ? <VerifyGuide link={link} handle={handle} name={name} /> : null}
        </View>

        <View
          style={{
            paddingHorizontal: t.spacing.lg,
            paddingBottom: t.spacing['2xl'],
            paddingTop: t.spacing.sm,
            borderTopWidth: 1,
            borderColor: t.color.hairline,
          }}
        >
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            style={{
              height: 48,
              borderRadius: t.radii.md,
              backgroundColor: t.color.brand,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Txt variant="bodyStrong" style={{ color: t.color.white }}>
              Got it
            </Txt>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** Small, quiet trigger button — sits above the copy-link field on the step. */
export function WatchGuideButton({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.spacing.sm,
        padding: t.spacing.md,
        borderRadius: t.radii.md,
        borderWidth: 1,
        borderColor: t.color.brand,
        backgroundColor: t.color.brandSoft,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 9,
          backgroundColor: t.color.brand,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Play size={16} color={t.color.white} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt variant="footnote" style={{ color: t.color.brandStrong, fontWeight: '600' }}>
          Watch how it works — 30 seconds
        </Txt>
        <Txt variant="footnote" tone="muted" style={{ fontSize: 12 }}>
          Copy · paste into your links · verify
        </Txt>
      </View>
    </Pressable>
  );
}
