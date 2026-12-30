/**
 * A creator's cards on Home (owner, 2026-12-30): flat grounds, words at the top
 * left, one large picture running off the bottom right corner. Every one opens a
 * section, and an arrow says so. A brand's Home still uses home-tiles.tsx.
 */
import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View, type ImageSourcePropType, type TextStyle, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { ArrowRight, ArrowUpRight, type LucideIcon } from 'lucide-react-native';
import { CARD_ART } from '@/lib/home-art';
import { useTheme } from '@/lib/theme';
import type { RequestCounts } from '@/lib/use-request-counts';
import { NetworkStrip, networkOrder } from '@/components/network-strip';
import { PressableScale, Txt } from '@/components/ui';

type Ground = 'grey' | 'pink' | 'white' | 'brand';

/** The sizes from the approved drawing. The words on a square card do not grow with
 *  the phone's text setting: there is a picture beside them. */
const CARD_TITLE: TextStyle = { fontSize: 16, lineHeight: 20, fontWeight: '600', letterSpacing: -0.25 };
const BIG_TITLE: TextStyle = { fontSize: 19, lineHeight: 23, fontWeight: '600', letterSpacing: -0.45 };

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
  /** A web address under the title, small. */
  address?: string;
  /** The sign people know for this number from other apps, over it. */
  icon?: LucideIcon;
  /** The big number, and what it counts said smaller beside it. */
  figure?: string;
  unit?: string;
  /** Under it, one line each. `mine` is said in pink: it is waiting for them. */
  lines: { text: string; mine?: boolean }[];
  art?: ImageSourcePropType;
  /** A line of every network under the title, these ones in colour. */
  socials?: string[];
  ground?: Ground;
  onPress: () => void;
}

/**
 * Title at the top, the number low in the card with a little room under it. The
 * picture stands in the bottom right corner of every one, half the card high and
 * running a little off the edge (owner, 2026-12-30).
 */
function SquareCard({ card, width }: { card: Square; width: number }) {
  const t = useTheme();
  const ground = useGround(card.ground);
  const Icon = card.icon;
  const small = width < 150;
  const pad = small ? 13 : 16;
  const two = card.lines.length > 1;
  const art = Math.round(width * (card.figure ? (small ? 0.68 : 0.72) : 0.66));
  const lines = card.lines.map((l) => (
    <Txt key={l.text} variant="footnote" tone={l.mine ? 'brand' : 'muted'} maxFontSizeMultiplier={1} numberOfLines={1} style={[{ fontWeight: l.mine ? '600' : '500' }, small && two ? { fontSize: 11, lineHeight: 15 } : null]}>{l.text}</Txt>
  ));
  const missing = card.socials ? networkOrder(card.socials).filter((n) => !n.on).map((n) => n.label) : [];
  return (
    <PressableScale
      onPress={card.onPress}
      accessibilityRole="button"
      accessibilityLabel={`${card.title}: ${[card.address, card.figure && `${card.figure} ${card.unit ?? ''}`.trim(), ...card.lines.map((l) => l.text), missing.length && `Not added yet: ${missing.join(', ')}`].filter(Boolean).join('. ')}`}
      style={{ width, height: width }}
    >
      <View style={[ground, { flex: 1, padding: pad, paddingBottom: pad + 4 }]}>
        {/* Before the picture, so the networks pass behind the phone. */}
        {card.socials ? (
          <View style={{ position: 'absolute', left: 0, top: small ? 38 : 52 }}>
            <NetworkStrip connected={card.socials} width={width} size={small ? 27 : 40} pad={pad} />
          </View>
        ) : null}
        <Image source={card.art} contentFit="contain" accessible={false} style={{ position: 'absolute', width: art, height: art, right: -width * (two ? (small ? 0.33 : 0.26) : small && card.figure ? 0.2 : 0.13), bottom: -width * 0.08 }} />
        <Txt maxFontSizeMultiplier={1} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[card.figure || small ? CARD_TITLE : BIG_TITLE, { marginRight: 28 }]}>{card.title}</Txt>
        {card.address ? <Txt maxFontSizeMultiplier={1} tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} ellipsizeMode="middle" style={{ marginTop: 2, fontSize: small ? 10.5 : 11.5, lineHeight: 15, fontWeight: '500' }}>{card.address}</Txt> : null}
        {card.figure ? (
          <View style={{ marginTop: 'auto' }}>
            {Icon ? <Icon size={small ? 20 : 23} strokeWidth={2.1} color={t.color.content} /> : null}
            {/* Smaller before it runs under the picture. */}
            <View style={{ maxWidth: width * (two ? 0.5 : 0.44) }}>
            <Txt maxFontSizeMultiplier={1} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontSize: small ? 26 : 31, lineHeight: small ? 31 : 36, fontWeight: '500', letterSpacing: -1.3, fontVariant: ['tabular-nums'] }}>
              {card.figure}
              {card.unit ? <Txt style={{ fontSize: small ? 13 : 15, fontWeight: '500', letterSpacing: -0.2 }}>{` ${card.unit}`}</Txt> : null}
            </Txt>
            </View>
            {lines}
          </View>
        ) : <View style={{ marginTop: 4 }}>{lines}</View>}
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
      <View style={[useGround(), { height: 142, padding: 20 }]}>
        <Image source={art} contentFit="contain" accessible={false} style={{ position: 'absolute', right: 28, bottom: -14, width: 142, height: 142 }} />
        <View style={{ width: '52%', gap: 5 }}>
          <Txt style={BIG_TITLE}>{title}</Txt>
          <Txt variant="footnote" tone="muted">{note}</Txt>
        </View>
        <OpenMark />
      </View>
    </PressableScale>
  );
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  const small = useWindowDimensions().width < 350;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label} your page`} style={({ pressed }) => ({ height: 48, paddingHorizontal: small ? 14 : 18, borderRadius: 24, backgroundColor: '#FFFFFF', justifyContent: 'center', opacity: pressed ? 0.75 : 1 })}>
      <Txt maxFontSizeMultiplier={1} style={{ color: '#111114', fontWeight: '600', fontSize: small ? 14 : 15, lineHeight: 20 }}>{label}</Txt>
    </Pressable>
  );
}

/** Their public page, and the three things people do with it. */
export function PageCard({ onShare, onEdit, onDesign }: { onShare: () => void; onEdit: () => void; onDesign: () => void }) {
  const t = useTheme();
  const small = useWindowDimensions().width < 350;
  return (
    <View style={[useGround('brand'), { height: 188, padding: 16, justifyContent: 'space-between' }]}>
      <Image source={CARD_ART.profile} contentFit="contain" contentPosition="bottom right" accessible={false} style={{ position: 'absolute', right: small ? -80 : -34, bottom: -30, width: 170, height: 170 }} />
      <View style={{ gap: 5, paddingTop: 4, paddingLeft: 4 }}>
        <Txt style={[BIG_TITLE, { color: t.color.white }]}>{'One link for\neverything'}</Txt>
        <Txt variant="footnote" style={{ color: t.color.white }}>This is what brands see</Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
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
  const size = small ? 42 : 62;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: small ? 9 : 14 }}>
      <Image source={art} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
      <View style={{ flex: 1, gap: 1 }}>
        <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={CARD_TITLE}>{title}</Txt>
        <Txt variant="footnote" tone="soft" numberOfLines={2}>{note}</Txt>
      </View>
      <View style={{ height: 38, paddingHorizontal: small ? 13 : 18, borderRadius: 19, backgroundColor: t.color.brand, justifyContent: 'center' }}>
        <Txt variant="footnote" style={{ color: t.color.white, fontSize: 14, fontWeight: '600' }}>{button}</Txt>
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
          <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ marginVertical: 2, fontSize: 36, lineHeight: 44, fontWeight: '600', letterSpacing: -1.4, fontVariant: ['tabular-nums'] }}>{figure}</Txt>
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
