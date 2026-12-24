/**
 * Proving one social account is yours: copy your Influnet link, add it to that
 * account, come back and check. The wording comes from ownershipGuide() in
 * @influnet/core, so the app, the web and the server's errors all agree.
 */
import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Check, Copy, ExternalLink } from 'lucide-react-native';
import { WHY_VERIFY, ownershipGuide, socialNetwork, type SocialNetwork } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { openInstagramProfile } from '@/lib/instagram';
import { Button, Txt } from '@/components/ui';

export function VerifyAccountSteps({
  platform,
  handle,
  onVerified,
  onLater,
}: {
  platform: SocialNetwork;
  handle: string;
  onVerified: () => void;
  onLater: () => void;
}) {
  const t = useTheme();
  const net = socialNetwork(platform)!;
  const guide = ownershipGuide(platform)!;
  const [link, setLink] = useState('');
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await endpoints.checkOwnership<{ profile_url: string; already_verified?: boolean }>({
        action: 'initiate',
        platform,
        handle,
      });
      if (!live) return;
      if (!res.ok || !res.data) return setError(res.error ?? 'Could not start. Please try again.');
      if (res.data.already_verified) return onVerified();
      setLink(res.data.profile_url);
    })();
    return () => {
      live = false;
    };
    // Once per account (and per "Try again"), not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform, handle, attempt]);

  async function check() {
    setChecking(true);
    setError(null);
    const res = await endpoints.checkOwnership<{ verified: boolean; message?: string }>({
      action: 'confirm',
      platform,
      handle,
    });
    setChecking(false);
    if (res.ok && res.data?.verified) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return onVerified();
    }
    setError(res.data?.message ?? res.error ?? "We couldn't check just now. Please try again in a minute.");
  }

  async function copy() {
    await Clipboard.setStringAsync(link);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <View style={{ gap: t.spacing.lg }}>
      <View style={{ gap: 4 }}>
        <Txt variant="bodyStrong">{WHY_VERIFY.title}</Txt>
        {WHY_VERIFY.points.map((p) => (
          <Txt key={p} variant="footnote" tone="soft">
            {p}
          </Txt>
        ))}
      </View>

      <View style={{ gap: t.spacing.sm }}>
        <Txt variant="bodyStrong">1. Copy your Influnet link</Txt>
        <Txt variant="callout" tone="soft" numberOfLines={1}>
          {link ? link.replace(/^https?:\/\//, '') : 'Getting your link…'}
        </Txt>
        <Button
          label={copied ? 'Copied' : 'Copy link'}
          variant="secondary"
          size="md"
          disabled={!link}
          icon={copied ? <Check size={16} color={t.color.ok} /> : <Copy size={16} color={t.color.content} />}
          onPress={() => void copy()}
        />
      </View>

      <View style={{ gap: t.spacing.sm }}>
        <Txt variant="bodyStrong">2. Add it to your {guide.place}</Txt>
        {guide.steps.map((s) => (
          <Txt key={s} variant="footnote" tone="soft">
            • {s}
          </Txt>
        ))}
        <Button
          label={`Open ${net.label}`}
          variant="secondary"
          size="md"
          icon={<ExternalLink size={16} color={t.color.content} />}
          onPress={() => {
            if (platform === 'instagram') void openInstagramProfile(handle);
            else void Linking.openURL(guide.editUrl).catch(() => setError(`Could not open ${net.label}. Open it yourself, then come back.`));
          }}
        />
      </View>

      <View style={{ gap: t.spacing.sm }}>
        <Txt variant="bodyStrong">3. Come back and check</Txt>
        <Button
          label={checking ? `Checking ${net.label}…` : "I've added it, verify"}
          onPress={() => void check()}
          loading={checking}
          disabled={!link || checking}
        />
        {checking ? (
          <Txt variant="footnote" tone="muted">
            This can take up to a minute.
          </Txt>
        ) : null}
        {error ? (
          <Txt variant="footnote" tone="danger">
            {error}
          </Txt>
        ) : null}
        {error && !link ? (
          <Button
            label="Try again"
            variant="secondary"
            size="md"
            onPress={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          />
        ) : null}
        <Button label="Later" variant="ghost" size="md" onPress={onLater} disabled={checking} />
      </View>
    </View>
  );
}
