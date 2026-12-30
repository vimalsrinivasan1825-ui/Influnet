/**
 * The line for a creator's Instagram bio: pick one of ours or type their own, see
 * how it will look, copy it with their link, and open Instagram.
 */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Check, Pencil } from 'lucide-react-native';
import { BIO_LINE, hasBioLine } from '@influnet/core';
import { BIO_MAX, snoozeBioLine, useOwnBioLine } from '@/lib/bio-line';
import { openInstagramProfile } from '@/lib/instagram';
import { useSession } from '@/lib/session';
import { publicProfileUrl } from '@/lib/site';
import { useTheme } from '@/lib/theme';
import { Avatar, Button, Field, KeyboardAvoider, ScreenScroll, StickyFooter, Txt } from '@/components/ui';

const LINES = [BIO_LINE, 'No DMs. Brand work on Influnet 👇', 'Collabs on Influnet, no DMs 👇'];
const STEPS = ['Copy the text', 'In Instagram, tap Edit profile, then Bio', 'Paste it and save'];

export default function BioLineScreen() {
  const t = useTheme();
  const profile = useSession((s) => s.profile);
  const userId = useSession((s) => s.session?.user.id);
  const { own, save } = useOwnBioLine(userId);
  /** Which of ours, or null for their own words. */
  const [pick, setPick] = useState<number | null>(0);
  const [typed, setTyped] = useState('');
  const [copied, setCopied] = useState(false);
  // What they wrote last time comes back, chosen.
  useEffect(() => {
    if (!own) return;
    const ours = LINES.indexOf(own);
    if (ours >= 0) setPick(ours);
    else {
      setTyped(own);
      setPick(null);
    }
  }, [own]);

  const username = profile?.username;
  const link = username ? publicProfileUrl(username) : '';
  const shown = link.replace(/^https?:\/\//, '');
  const line = pick === null ? typed.trim() : LINES[pick];
  const room = BIO_MAX - link.length - 1;
  const choose = (n: number | null) => {
    setPick(n);
    setCopied(false);
  };
  const copy = async () => {
    await Clipboard.setStringAsync(`${line}\n${link}`);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    save(line === BIO_LINE ? null : line);
    if (userId) snoozeBioLine(userId);
    setCopied(true);
  };

  const row = (on: boolean) => ({
    flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, minHeight: 54, paddingHorizontal: 16, paddingVertical: 12,
    borderRadius: 18, borderWidth: 1.5, borderColor: on ? t.color.brand : t.color.hairline, backgroundColor: on ? t.color.brandSoft : t.color.surfaceCard,
  });
  const dot = (on: boolean) => (
    <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: on ? 0 : 1.5, borderColor: t.color.hairlineStrong, backgroundColor: on ? t.color.brand : 'transparent' }}>
      {on ? <Check size={14} strokeWidth={3} color={t.color.white} /> : null}
    </View>
  );

  return (
    <KeyboardAvoider>
      <ScreenScroll contentContainerStyle={{ paddingTop: t.spacing.sm, gap: t.spacing.xl }}>
        <View accessible accessibilityLabel={`Your bio will say: ${line || 'your words'}. ${shown}`} style={{ borderRadius: 26, padding: 18, gap: 12, backgroundColor: t.color.surfaceMuted }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar name={profile?.name ?? username ?? ''} uri={profile?.avatar_url} size={54} />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong" numberOfLines={1}>{profile?.name ?? username}</Txt>
              <Txt variant="footnote" tone="muted" numberOfLines={1}>{profile?.instagram_handle ? `@${profile.instagram_handle.replace(/^@/, '')}` : 'Your Instagram'}</Txt>
            </View>
          </View>
          <View>
            <Txt variant="callout" tone={line ? 'default' : 'muted'}>{line || 'Your words show here'}</Txt>
            <Txt variant="callout" style={{ color: '#385898', fontWeight: '500' }} numberOfLines={1}>{shown}</Txt>
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <Txt variant="title3">Pick a line</Txt>
          {LINES.map((l, n) => (
            <Pressable key={l} onPress={() => choose(n)} accessibilityRole="radio" accessibilityState={{ checked: pick === n }} accessibilityLabel={l} style={row(pick === n)}>
              <Txt variant="callout" style={{ flex: 1, fontWeight: '500' }}>{l}</Txt>
              {dot(pick === n)}
            </Pressable>
          ))}
          <Pressable onPress={() => choose(null)} accessibilityRole="radio" accessibilityState={{ checked: pick === null }} accessibilityLabel="Write my own" style={row(pick === null)}>
            <Pencil size={18} color={pick === null ? t.color.brand : t.color.contentMuted} />
            <Txt variant="callout" style={{ flex: 1, fontWeight: '500' }}>Write my own</Txt>
            {dot(pick === null)}
          </Pressable>
          {pick === null ? (
            <Field
              value={typed}
              onChangeText={(v) => {
                setTyped(v);
                setCopied(false);
              }}
              autoFocus={!own}
              multiline
              maxLength={Math.max(20, room)}
              placeholder="No DMs. Collabs on Influnet"
              accessibilityLabel="Your own line"
              hint={line && !hasBioLine(`${line}\n${link}`) ? 'Keep "No DMs" in it, so we know it is there and stop reminding you.' : `${Math.max(0, room - typed.length)} letters left`}
            />
          ) : null}
        </View>

        <View style={{ gap: 12 }}>
          <Txt variant="title3">How to add it</Txt>
          {STEPS.map((s, n) => (
            <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brand }}>
                <Txt maxFontSizeMultiplier={1} style={{ color: t.color.white, fontSize: 12, lineHeight: 15, fontWeight: '700' }}>{n + 1}</Txt>
              </View>
              <Txt variant="callout" style={{ flex: 1 }}>{s}</Txt>
            </View>
          ))}
        </View>
      </ScreenScroll>
      <StickyFooter>
        {copied ? (
          <View style={{ gap: 8 }}>
            <Txt variant="footnote" tone="ok" center style={{ fontWeight: '600' }}>Copied. Now paste it in your bio.</Txt>
            <Button label="Open Instagram" onPress={() => void openInstagramProfile(profile?.instagram_handle)} />
          </View>
        ) : (
          <Button label="Copy text and link" disabled={!line || !link} onPress={copy} />
        )}
      </StickyFooter>
    </KeyboardAvoider>
  );
}
