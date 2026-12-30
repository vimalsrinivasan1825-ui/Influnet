/**
 * A creator's cards on Home (owner, 2026-12-30): flat grounds, words at the top
 * left, one large picture running off the bottom right corner. Every one opens a
 * section, and an arrow says so. A brand's Home still uses home-tiles.tsx.
 */
import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View, type ImageSourcePropType, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react-native';
import { CARD_ART } from '@/lib/home-art';
import { useTheme } from '@/lib/theme';
import type { RequestCounts } from '@/lib/use-request-counts';
import { PressableScale, Txt } from '@/components/ui';

type Ground = 'grey' | 'pink' | 'white' | 'brand';

/** The card's colours, so nothing on Home needs a shadow to be seen. */
export function useGround(ground: Ground = 'grey'): ViewStyle {
  const t = useTheme();
  const dark = t.scheme === 'dark';
  const colour = {
    grey: dark ? t.color.surfaceMuted : '#F2F3F5',
    pink: dark ? t.color.brandSoft : '#FDEAF3',
    white: t.color.surfaceCard,
    brand: t.color.brand,
  }[ground];
  return { backgroundColor: colour, borderRadius: 26, overflow: 'hidden', borderWidth: ground === 'white' ? 1.5 : 0, borderColor: t.color.hairline };
}

/** Tapping it opens app/ask.tsx, where the typing happens. */
export function AskBar({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel="Search. What do you want to do?">
      <View style={[useGround(), { height: 54, borderRadius: 27, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 18 }]}>
        <Search size={21} strokeWidth={2.4} color={t.color.brand} />
        <Txt variant="callout" tone="muted" style={{ fontWeight: '500' }}>What do you want to do?</Txt>
      </View>
    </PressableScale>
  );
}

function OpenMark({ plain }: { plain?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ position: 'absolute', right: 11, top: 11, width: 28, height: 28, borderRadius: 14, backgroundColor: plain ? 'transparent' : t.color.surfaceCard, alignItems: 'center', justifyContent: 'center' }}>
      <ArrowUpRight size={16} strokeWidth={2.4} color={t.color.content} />
    </View>
  );
}

export interface Square {
  key: string;
  title: string;
  /** The big number, and what it counts said smaller beside it. */
  figure?: string;
  unit?: string;
  /** Under it, one line each. `mine` is said in pink: it is waiting for them. */
  lines: { text: string; mine?: boolean }[];
  art: ImageSourcePropType;
  ground?: Ground;
  onPress: () => void;
}

function SquareCard({ card, width }: { card: Square; width: number }) {
  const t = useTheme();
  const small = width < 150;
  const pad = small ? 13 : 16;
  // More lines, smaller picture: the words are never covered.
  // On the smallest phones only the first line fits above it.
  const lines = small ? card.lines.slice(0, 1) : card.lines;
  const share = lines.length > 1 ? 0.42 : card.figure ? (small ? 0.44 : 0.52) : 0.62;
  return (
    <PressableScale
      onPress={card.onPress}
      accessibilityRole="button"
      accessibilityLabel={`${card.title}: ${[card.figure && `${card.figure} ${card.unit ?? ''}`.trim(), ...card.lines.map((l) => l.text)].filter(Boolean).join('. ')}`}
      style={{ width, height: width }}
    >
      <View style={[useGround(card.ground), { flex: 1, padding: pad }]}>
        <Image source={card.art} contentFit="contain" contentPosition="bottom right" accessible={false} style={{ position: 'absolute', right: -width * 0.045, bottom: -width * 0.05, width: width * share, height: width * share }} />
        <Txt variant="callout" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontWeight: '600', marginRight: 26 }}>{card.title}</Txt>
        {card.figure ? (
          <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ marginTop: small ? 4 : 8, fontSize: small ? 25 : 30, lineHeight: small ? 31 : 37, fontWeight: '600', letterSpacing: -0.9, fontVariant: ['tabular-nums'] }}>
            {card.figure}
            {card.unit ? <Txt style={{ fontSize: 14, fontWeight: '500', letterSpacing: 0, color: t.color.contentSoft }}>{` ${card.unit}`}</Txt> : null}
          </Txt>
        ) : null}
        {lines.map((l) => (
          <Txt key={l.text} variant="footnote" tone={l.mine ? 'brand' : 'muted'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ marginTop: 1, fontWeight: l.mine ? '600' : '500' }}>{l.text}</Txt>
        ))}
        <OpenMark plain={card.ground === 'white'} />
      </View>
    </PressableScale>
  );
}

/** Two to a row, always square. */
export function SquareCards({ cards }: { cards: Square[] }) {
  const t = useTheme();
  const width = Math.floor((useWindowDimensions().width - t.spacing.screen * 2 - 12) / 2);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      {cards.map((c) => <SquareCard key={c.key} card={c} width={width} />)}
    </View>
  );
}

/** A row of its own, for something to read or someone to ask. */
export function WideCard({ title, note, art, onPress }: { title: string; note: string; art: ImageSourcePropType; onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${note}`}>
      <View style={[useGround(), { height: 136, padding: 20 }]}>
        <Image source={art} contentFit="contain" accessible={false} style={{ position: 'absolute', right: 30, bottom: -14, width: 138, height: 138 }} />
        <View style={{ width: '50%', gap: 3 }}>
          <Txt variant="title3">{title}</Txt>
          <Txt variant="footnote" tone="muted">{note}</Txt>
        </View>
        <OpenMark />
      </View>
    </PressableScale>
  );
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label} your page`} style={({ pressed }) => ({ height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#FFFFFF', justifyContent: 'center', opacity: pressed ? 0.75 : 1 })}>
      <Txt variant="footnote" style={{ color: '#111114', fontWeight: '600', fontSize: 14 }}>{label}</Txt>
    </Pressable>
  );
}

/** Their public page, and the three things people do with it. */
export function PageCard({ onShare, onEdit, onDesign }: { onShare: () => void; onEdit: () => void; onDesign: () => void }) {
  const t = useTheme();
  const small = useWindowDimensions().width < 350;
  return (
    <View style={[useGround('brand'), { height: 172, padding: 18, justifyContent: 'space-between' }]}>
      <Image source={CARD_ART.profile} contentFit="contain" contentPosition="bottom right" accessible={false} style={{ position: 'absolute', right: small ? -44 : -14, bottom: -34, width: 158, height: 158 }} />
      <View style={{ gap: 4 }}>
        <Txt variant="title3" style={{ color: t.color.white }}>{'One link for\neverything'}</Txt>
        <Txt variant="footnote" style={{ color: t.color.white }}>This is what brands see</Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: 7 }}>
        <Pill label="Share" onPress={onShare} />
        <Pill label="Edit" onPress={onEdit} />
        <Pill label="Design" onPress={onDesign} />
      </View>
    </View>
  );
}

/** A picture, two lines and a button: something is waiting for an answer. */
function AskRow({ art, title, note, button }: { art: ImageSourcePropType; title: string; note: string; button: string }) {
  const t = useTheme();
  const small = useWindowDimensions().width < 350;
  const size = small ? 42 : 58;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: small ? 9 : 12 }}>
      <Image source={art} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
      <View style={{ flex: 1, gap: 1 }}>
        <Txt variant="callout" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontWeight: '600' }}>{title}</Txt>
        <Txt variant="footnote" tone="soft" numberOfLines={2}>{note}</Txt>
      </View>
      <View style={{ height: 38, paddingHorizontal: small ? 13 : 18, borderRadius: 19, backgroundColor: t.color.brand, justifyContent: 'center' }}>
        <Txt variant="footnote" style={{ color: t.color.white, fontWeight: '600' }}>{button}</Txt>
      </View>
    </View>
  );
}

/** Terms a brand sent. Only there while one waits: it is the start of a paid job. */
export function ProposalCard({ count, note, onPress }: { count: number; note: string; onPress: () => void }) {
  const title = count === 1 ? 'New proposal' : `${count} new proposals`;
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${note}`}>
      <View style={[useGround('pink'), { padding: 16 }]}><AskRow art={CARD_ART.proposal} title={title} note={note} button="Review" /></View>
    </PressableScale>
  );
}

/**
 * What became of the requests brands sent. All four parts always show, 0
 * included, so a creator knows what this card will tell them (owner, 2026-12-27).
 * One that could not be read shows a dash, never a made-up 0.
 */
export function RequestsCard({ counts, onPress }: { counts: RequestCounts; onPress: () => void }) {
  const t = useTheme();
  const parts = [
    { label: 'Accepted', value: counts.accepted, dot: '#12A150' },
    { label: 'On hold', value: counts.on_hold, dot: '#E89B0C' },
    { label: 'Unread', value: counts.not_opened, dot: t.color.brand },
    { label: 'Declined', value: counts.declined, dot: t.color.contentMuted },
  ];
  const waiting = counts.waiting ?? 0;
  const title = waiting ? 'New requests' : 'Requests';
  const note = waiting
    ? `${waiting} ${waiting === 1 ? 'brand is' : 'brands are'} waiting`
    : counts.received > 0 ? `${counts.received} received, all answered` : 'Share your link so brands can find you';
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${note}. ${parts.map((p) => `${p.label} ${p.value ?? 'not known'}`).join(', ')}`}>
      <View style={[useGround('pink'), { padding: 16, gap: 14 }]}>
        <AskRow art={CARD_ART.requests} title={title} note={note} button="View" />
        <View style={{ flexDirection: 'row', gap: 6, borderTopWidth: 1, borderTopColor: 'rgba(217,11,124,0.16)', paddingTop: 13 }}>
          {parts.map((p) => (
            <View key={p.label} style={{ flex: 1, gap: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.dot }} />
                <Txt variant="title3" style={{ fontVariant: ['tabular-nums'] }}>{p.value ?? '–'}</Txt>
              </View>
              <Txt variant="caption" tone="soft" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontWeight: '500' }}>{p.label}</Txt>
            </View>
          ))}
        </View>
      </View>
    </PressableScale>
  );
}

export function MoneyCard({ label, figure, note, chart, onPress }: { label: string; figure: string; note: string; chart?: ReactNode; onPress: () => void }) {
  const t = useTheme();
  const small = useWindowDimensions().width < 350;
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${figure}. ${note}`}>
      <View style={[useGround('white'), { padding: 18, flexDirection: 'row', alignItems: 'center', gap: small ? 8 : 12 }]}>
        <View style={{ flex: 1 }}>
          <Txt variant="footnote" tone="muted" numberOfLines={1} style={{ fontWeight: '500' }}>{label}</Txt>
          <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ marginTop: 3, fontSize: 32, lineHeight: 40, fontWeight: '600', letterSpacing: -1, fontVariant: ['tabular-nums'] }}>{figure}</Txt>
          <Txt variant="footnote" tone="muted" numberOfLines={1}>{note}</Txt>
          {chart ? <View style={{ marginTop: 14 }}>{chart}</View> : null}
        </View>
        <Image source={CARD_ART.money} contentFit="contain" accessible={false} style={{ width: small ? 76 : 100, height: small ? 76 : 100 }} />
        <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.color.brand, alignItems: 'center', justifyContent: 'center' }}>
          <ArrowRight size={18} color={t.color.white} />
        </View>
      </View>
    </PressableScale>
  );
}
