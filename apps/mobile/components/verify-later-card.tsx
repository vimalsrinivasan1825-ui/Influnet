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
  onRetry,
}: {
  handle: string;
  chosen: boolean;
  onChoose: () => void;
  /** Where this card stands in for the Connect button. */
  onRetry?: () => void;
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
      <Txt variant="bodyStrong">{chosen ? `${at} added, not verified yet` : 'Instagram checks are down right now'}</Txt>
      <Txt variant="footnote" tone="muted">
        {chosen
          ? "Tap Continue to finish signing up. We'll remind you to verify it once checks are working. Brands see it after that."
          : `It's on our side, and you can still sign up. Add ${at} now and we'll remind you to verify it later.`}
      </Txt>
      {chosen ? null : <Button label="Add it and verify later" size="md" onPress={onChoose} />}
      {onRetry ? <Button label="Check again" variant="ghost" size="md" onPress={onRetry} /> : null}
    </View>
  );
}
