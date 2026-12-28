/**
 * "Add it now, verify later", shown in signup only while Instagram checks are
 * down (the server decides, see lookupUnavailableBody on the website side).
 * The account stays unverified and reminders follow.
 */
import { View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { Button, Txt } from '@/components/ui';

export function VerifyLaterCard({
  handle,
  chosen,
  onChoose,
}: {
  handle: string;
  chosen: boolean;
  onChoose: () => void;
}) {
  const t = useTheme();
  const at = `@${handle.replace(/^@/, '').trim()}`;
  return (
    <View
      style={{
        gap: t.spacing.sm,
        padding: t.spacing.lg,
        borderRadius: t.radii.md,
        backgroundColor: t.color.surfaceMuted,
      }}
    >
      <Txt variant="bodyStrong">{chosen ? `${at} added, not verified yet` : 'You can still sign up'}</Txt>
      <Txt variant="footnote" tone="muted">
        {chosen
          ? "Tap Continue to finish signing up. We'll remind you to verify it once checks are working. Brands see it after that."
          : `Add ${at} now and verify it later. We'll remind you once checks are working.`}
      </Txt>
      {chosen ? null : <Button label="Add it and verify later" variant="secondary" size="md" onPress={onChoose} />}
    </View>
  );
}
