/**
 * The collab with Influnet, as one white card: on Home, on the Requests and
 * Projects tabs, and as a row in Messages. Says whose move it is and opens it.
 */
import { View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { collabChat, collabOpen, firstCollabCard, followersShort, type FirstCollab, type FirstCollabState, type FirstCollabTerms } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { PressableScale, Txt } from '@/components/ui';

const LOGO = require('@/assets/icon.png');

const STEP_ART = { offered: ART.gift, accepted: ART.camera, planned: ART.calendar, counting: ART.rocket, won: ART.trophy, missed: ART.camera };
/** The team's own picture for this step, or the one built in. */
export const collabArt = (c: FirstCollab, terms?: FirstCollabTerms): ImageSourcePropType => {
  // No trophy over "Your reel is missing".
  const step = c.status === 'won' && c.reel_state === 'missing' ? 'missed' : c.status;
  const own = terms?.copy?.art?.[step];
  return own ? { uri: own } : STEP_ART[step];
};

function Row({ art, title, body, onPress, label }: { art: ImageSourcePropType; title: string; body: string; onPress: () => void; label: string | null }) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${body}`}>
      <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: t.color.surfaceCard, borderRadius: 26, padding: 14, paddingRight: 18 }, t.shadows.card]}>
        <Image source={art} contentFit="contain" accessible={false} style={{ width: 62, height: 62 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt variant="title3" numberOfLines={2}>{title}</Txt>
          <Txt variant="footnote" tone="muted" numberOfLines={2}>{body}</Txt>
          {label ? <Txt variant="footnote" tone="brand" style={{ fontWeight: '700', marginTop: 4 }}>{label}</Txt> : null}
        </View>
        <ChevronRight size={18} color={t.color.contentMuted} />
      </View>
    </PressableScale>
  );
}

/** `locked` also shows what is needed to get it, for those who have none yet. */
export function FirstCollabCard({ state, locked = false, finished = false }: { state: FirstCollabState | null; locked?: boolean; finished?: boolean }) {
  const router = useRouter();
  if (!state) return null;
  const { collab: c, terms } = state;
  if (c) {
    if (!finished && !collabOpen(c)) return null;
    const card = firstCollabCard(c, terms);
    return <Row art={collabArt(c, terms)} title={card.title} body={card.body} label={card.yours ? card.button : null} onPress={() => router.push('/first-collab')} />;
  }
  if (!locked || !state.locked) return null;
  return state.locked.reason === 'verify' ? (
    <Row art={ART.gift} title="Your first collab" body={`Verify your Instagram. With ${followersShort(terms.min_followers)} followers or more, it opens for you.`} label="Verify Instagram" onPress={() => router.push('/verification')} />
  ) : (
    <Row art={ART.gift} title={`A collab opens at ${followersShort(terms.min_followers)}`} body={`You have ${followersShort(state.locked.followers ?? 0)} followers so far.`} label={null} onPress={() => router.push('/first-collab')} />
  );
}

/** The guided chat's row in Messages, drawn like the ones below it. */
export function CollabChatRow({ state }: { state: FirstCollabState | null }) {
  const t = useTheme();
  const router = useRouter();
  if (!state?.collab) return null;
  const last = collabChat(state, null).at(-1);
  return (
    <PressableScale onPress={() => router.push('/first-collab/chat')} accessibilityRole="button" accessibilityLabel={`Influnet. ${last?.text ?? ''}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 7 }}>
        <Image source={LOGO} accessible={false} style={{ width: 56, height: 56, borderRadius: 18 }} />
        <View style={{ flex: 1, gap: 3 }}>
          <Txt variant="bodyStrong" numberOfLines={1}>Influnet</Txt>
          <Txt variant="footnote" tone="muted" numberOfLines={1}>{last ? `${last.from === 'me' ? 'You: ' : ''}${last.text}` : ''}</Txt>
        </View>
        {state.collab.status === 'offered' ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.color.brand }} /> : null}
      </View>
    </PressableScale>
  );
}
