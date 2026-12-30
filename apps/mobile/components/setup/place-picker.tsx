/**
 * Where they are based. Typing moves the landmarks to the place being typed; written in
 * full, it stands in the middle. A town we do not know still works: they say its state.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { INDIAN_CITIES, INDIAN_STATES, placeArt, placeWhileTyping, type Place } from '@influnet/core';
import { Chip, ChipRail, Field, Txt } from '@/components/ui';
import { useTheme } from '@/lib/theme';
import { PlaceStrip } from './place-strip';

export interface PlaceAnswer { city: string; state: string }

export function PlacePicker({ guess, city, state, onChange, height, typing, onTyping }: { guess: Place | null; city: string; state: string; onChange: (p: PlaceAnswer) => void; height: number; typing: boolean; onTyping: (on: boolean) => void }) {
  const t = useTheme();
  const [text, setText] = useState(city || state);
  const typed = placeWhileTyping(text);
  /** Tapped on the strip or in the list, for a town we do not know. */
  const [picked, setPicked] = useState(!typed?.exact ? state : '');
  const here = guess ?? (typed?.exact ? typed : picked ? { city: text.trim(), state: picked } : null);
  const shown = here ?? typed;
  const known = !!guess || !!typed?.exact;

  const landed = here ? `${here.city}|${here.state}` : '';
  const last = useRef(landed);
  useEffect(() => {
    if (landed && landed !== last.current) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    last.current = landed;
  }, [landed]);

  const write = (next: string, chosen = picked) => {
    setText(next);
    const p = placeWhileTyping(next);
    // The town's usual spelling is what is saved, however it was typed.
    onChange(p?.exact ? { city: p.city, state: p.state } : { city: next.trim(), state: chosen });
  };
  const pick = (s: string) => {
    if (guess) return;
    if (!text.trim() || typed?.exact) { setPicked(''); write(s); } else { setPicked(s); write(text, s); }
  };
  const q = text.trim().toLowerCase();
  const more = q.length > 1 && !known ? INDIAN_CITIES.filter((c) => c.toLowerCase().startsWith(q)).slice(0, 5) : [];
  const size = Math.max(120, Math.min(300, Math.round(height * (guess ? 0.36 : typing ? 0.2 : 0.33))));

  return (
    <View style={{ gap: t.spacing.lg, flexGrow: 1 }}>
      {guess ? null : (
        <>
          <Field value={text} onChangeText={(v) => write(v)} placeholder="Type your city" accessibilityLabel="Your city" autoCapitalize="words" autoCorrect={false} autoComplete="off" onFocus={() => onTyping(true)} onBlur={() => onTyping(false)} />
          {more.length > 0 ? (
            <View style={{ marginHorizontal: -t.spacing.screen, marginTop: -t.spacing.sm }}>
              <ChipRail>{more.map((c) => <Chip key={c} label={c} onPress={() => write(c)} />)}</ChipRail>
            </View>
          ) : null}
          {q.length > 2 && !typed ? (
            <View style={{ gap: 4 }}>
              <Txt variant="footnote" tone="muted" style={{ fontWeight: '600' }}>Which state is that in?</Txt>
              <View style={{ marginHorizontal: -t.spacing.screen }}>
                <ChipRail>{INDIAN_STATES.map((s) => <Chip key={s} label={s} selected={picked === s} onPress={() => pick(s)} />)}</ChipRail>
              </View>
            </View>
          ) : null}
        </>
      )}
      <View style={{ marginHorizontal: -t.spacing.screen, paddingTop: 14, paddingBottom: 16, gap: 10, backgroundColor: '#F3F3F5' }}>
        <PlaceStrip state={shown?.state ?? null} city={shown?.city ?? ''} size={size} onPick={pick} />
        <View style={{ alignItems: 'center', minHeight: 50, paddingHorizontal: 20 }}>
          <Txt variant="title1" center numberOfLines={1} adjustsFontSizeToFit style={{ opacity: here ? 1 : 0.35 }}>{shown ? shown.city || shown.state : 'India'}</Txt>
          <Txt variant="footnote" tone="muted" center numberOfLines={1}>{shown ? [...new Set([shown.city && shown.city !== shown.state ? shown.state : null, placeArt(shown).shows])].filter(Boolean).join(' · ') : 'Type your city above'}</Txt>
        </View>
      </View>
    </View>
  );
}
