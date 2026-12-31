/** "Have the team contact me": a call, or a conversation inside the app. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { collabHelpOpen, HELP_TIMES, isValidIndianPhone, sanitizePhoneInput, type HelpTime, type HelpWay } from '@influnet/core';
import { noteCollabOpen, useFirstCollab } from '@/lib/first-collab';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { WhiteCard } from '@/components/first-collab/parts';
import { DetailScreen } from '@/components/detail-screen';
import { Button, Chip, ChipWrap, Field, SegmentedControl, Txt } from '@/components/ui';

export default function FirstCollabHelp() {
  const t = useTheme();
  const router = useRouter();
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  const { state, step, busy, problem } = useFirstCollab();
  const known = useSession((s) => (s.profile as { phone?: string | null } | null)?.phone) ?? '';
  const [way, setWay] = useState<HelpWay>('call');
  const [phone, setPhone] = useState(known);
  const [time, setTime] = useState<HelpTime | null>(null);
  const [note, setNote] = useState('');
  const [bad, setBad] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => noteCollabOpen('help'), []);

  const send = async () => {
    if (way === 'call' && !isValidIndianPhone(phone)) return setBad(true);
    if (await step({ action: 'help', way, phone: way === 'call' ? phone : undefined, best_time: time ?? undefined, reason: reason || undefined, note: note.trim() || undefined })) setSent(true);
  };

  return (
    <DetailScreen art={ART.chat} title="Talk to our team">
      {sent ? (
        <View style={{ gap: t.spacing.lg }}>
          <Txt variant="title1" center accessibilityRole="header">{way === 'call' ? 'We will call you' : 'We will write to you'}</Txt>
          <Txt variant="body" tone="soft" center>{way === 'call' ? 'Someone from Influnet calls you about your collab.' : 'You will find our answer in Help & support, and we send you a notification.'}</Txt>
          {way === 'app' ? <Button variant="secondary" label="Open support" onPress={() => router.replace('/support')} /> : null}
          <Button variant="brand" label="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/first-collab'))} />
        </View>
      ) : state && !collabHelpOpen(state.terms) ? (
        <View style={{ gap: t.spacing.lg }}>
          <Txt variant="title1" center accessibilityRole="header">{state.help ? 'We have your request' : 'Ask in the chat'}</Txt>
          <Txt variant="body" tone="soft" center>{state.help ? (state.help.way === 'call' ? 'Someone from Influnet calls you about your collab.' : 'You will find our answer in Help & support.') : 'Our team is not taking requests right now. The chat answers your questions right away.'}</Txt>
          <Button variant="brand" label="Open the chat" onPress={() => router.replace('/first-collab/chat')} />
        </View>
      ) : (
        <View style={{ gap: t.spacing.lg }}>
          <View style={{ gap: 6 }}>
            <Txt variant="title1" center accessibilityRole="header">Talk to our team</Txt>
            <Txt variant="body" tone="soft" center>{state?.help ? 'You already asked, and we have it. Send this again to change it.' : 'Tell us how to reach you and we will help you get started.'}</Txt>
          </View>
          <SegmentedControl<HelpWay> segments={[{ value: 'call', label: 'Call me' }, { value: 'app', label: 'Write to me here' }]} value={way} onChange={setWay} />
          <WhiteCard>
            {way === 'call' ? (
              <>
                <Field label="Phone number" value={phone} onChangeText={(v) => { setPhone(sanitizePhoneInput(v)); setBad(false); }} keyboardType="phone-pad" autoComplete="tel" error={bad ? 'Enter a 10-digit mobile number' : null} />
                <Txt variant="footnote" style={{ fontWeight: '700' }}>Best time to call</Txt>
                <ChipWrap>{HELP_TIMES.map((h) => <Chip key={h.key} label={h.label} selected={time === h.key} onPress={() => setTime(time === h.key ? null : h.key)} />)}</ChipWrap>
              </>
            ) : null}
            <Field label="Anything we should know? (optional)" value={note} onChangeText={setNote} multiline maxLength={500} />
          </WhiteCard>
          {problem ? <Txt variant="footnote" tone="danger" center>{problem}</Txt> : null}
          <Button variant="brand" label={way === 'call' ? 'Ask for a call' : 'Ask for a message'} loading={busy === 'help'} onPress={() => void send()} />
        </View>
      )}
    </DetailScreen>
  );
}
