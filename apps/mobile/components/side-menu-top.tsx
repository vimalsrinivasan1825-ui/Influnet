/**
 * The top of the side menu: a creator's level under the name, or a business's own numbers. And the pale ground behind.
 */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Href } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import Animated, { useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { levelByNumber, LEVELS, type LevelUp } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { toConversationRows, type RawConversation, type RawConversationProject } from '@/lib/conversations';
import { fetchShared, isFetchFresh, peekFetchCache } from '@/lib/fetch-cache';
import { heroLook } from '@/lib/home-hero';
import type { HomePayload } from '@/lib/home-model';
import { useSession } from '@/lib/session';
import { useSideMenu } from '@/lib/use-side-menu';
import { useTheme } from '@/lib/theme';
import { Card, Txt } from '@/components/ui';
import { HeroMotion } from './home-hero-motion';
import { Medal } from './level-up/medal';
import { InstagramIcon } from './social-icons';

/** Pale grey, with faint rings, fading into the menu. It does not move. */
export function MenuGround({ width, height }: { width: number; height: number }) {
  const t = useTheme();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0 }}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="menuGround" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#DCDDE5" />
            <Stop offset="1" stopColor={t.color.surface} />
          </LinearGradient>
          <LinearGradient id="menuRings" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#ffffff" stopOpacity={0.75} />
            <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width={width} height={height} fill="url(#menuGround)" />
        {[70, 112, 154, 196, 238].map((r) => (
          <Circle key={r} cx={width / 2} cy={height * 0.3} r={r} fill="none" stroke="url(#menuRings)" strokeWidth={1.5} />
        ))}
      </Svg>
    </View>
  );
}

/** Seconds, moving only while the menu is fully in. Shared by everything that floats here. */
export function useMenuClock(on: boolean): SharedValue<number> {
  const still = useReducedMotion();
  const clock = useSharedValue(3);
  const frame = useFrameCallback((f) => {
    clock.value += Math.min(60, f.timeSincePreviousFrame ?? 0) / 1000;
  }, false);
  useEffect(() => {
    frame.setActive(on && !still);
    return () => frame.setActive(false);
  }, [frame, on, still]);
  return clock;
}

/** Their level, on that badge's own moving background. */
export function LevelStrip({ levelUp, width, height, clock, paused, onPress }: { levelUp: LevelUp; width: number; height: number; clock: SharedValue<number>; paused: boolean; onPress: () => void }) {
  const t = useTheme();
  const level = levelByNumber(levelUp.level) ?? LEVELS[0];
  const look = heroLook(true, level.key);
  const art = height - 8;
  const white = { color: t.color.white };
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${level.name}, level ${level.level} of ${LEVELS.length}. See your level`}
      style={({ pressed }) => ({ height, borderRadius: 22, overflow: 'hidden', backgroundColor: look.deep, opacity: pressed ? 0.85 : 1 })}
    >
      <HeroMotion key={look.key} clock={clock} look={look} w={width} h={height} x={width - 14 - art / 2} y={height / 2} />
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 14 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="title2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[white, { fontWeight: '700' }]}>{level.name}</Txt>
          <Txt variant="footnote" style={[white, { fontWeight: '600' }]}>Level {level.level} of {LEVELS.length}</Txt>
        </View>
        <Medal level={level.key} size={art} alive paused={paused} />
      </View>
    </Pressable>
  );
}

/** In the badge's place until Instagram is verified: there is no badge to show yet. */
export function VerifyStrip({ height, onPress }: { height: number; onPress: () => void }) {
  const t = useTheme();
  const white = { color: t.color.white };
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Verify your Instagram to get your badge"
      style={({ pressed }) => ({ height, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingRight: 12, backgroundColor: t.color.content, opacity: pressed ? 0.85 : 1 })}
    >
      <InstagramIcon size={height - 36} />
      <View style={{ flex: 1 }}>
        <Txt variant="bodyStrong" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={white}>Get your badge</Txt>
        <Txt variant="footnote" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[white, { opacity: 0.78 }]}>Verify your Instagram</Txt>
      </View>
      <View style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center', backgroundColor: t.color.brand }}><Txt variant="footnote" style={[white, { fontWeight: '700' }]}>Verify</Txt></View>
    </Pressable>
  );
}

type Chats = { conversations: RawConversation[]; projects: RawConversationProject[] };

/** The same count the Connections screen shows, from the same answer. Null until known. */
function useConnections(): number | null {
  const open = useSideMenu((s) => s.settled);
  const me = useSession((s) => s.session?.user.id);
  const [data, setData] = useState<Chats | undefined>(() => peekFetchCache<Chats>('connections'));
  useEffect(() => {
    if (!open) return;
    let here = true;
    const latest = peekFetchCache<Chats>('connections');
    if (latest) setData(latest);
    if (!isFetchFresh('connections')) {
      void fetchShared('connections', () => endpoints.listConversations<Chats>()).then((res) => {
        if (here && res.ok && res.data) setData(res.data);
      });
    }
    return () => {
      here = false;
    };
  }, [open]);
  return data ? toConversationRows(data.conversations, data.projects, me).filter((r) => r.name && !r.gone).length : null;
}

export function BusinessCard({ home, go }: { home: HomePayload | undefined; go: (href: Href) => void }) {
  const t = useTheme();
  const connections = useConnections();
  const counts = home?.counts;
  const yours = counts?.your_turn ?? 0;
  const cells: { label: string; value: number | null | undefined; href: Href }[] = [
    { label: 'Connections', value: connections, href: '/connections' },
    { label: 'Active', value: counts?.ongoing, href: '/projects' },
    { label: 'Finished', value: counts?.completed, href: '/projects/finished' as Href },
  ];
  return (
    <Card padded={false} style={{ overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', paddingVertical: 2 }}>
        {cells.map((c, i) => (
          <Pressable
            key={c.label}
            onPress={() => go(c.href)}
            accessibilityRole="button"
            accessibilityLabel={`${c.value ?? 'Unknown'} ${i ? `${c.label.toLowerCase()} projects` : 'connections'}`}
            style={({ pressed }) => ({ flex: i ? 1 : 1.25, alignItems: 'center', paddingVertical: 8, borderLeftWidth: i ? 1 : 0, borderLeftColor: t.color.hairline, opacity: pressed ? 0.6 : 1 })}
          >
            <Txt variant="title1" style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>{c.value ?? '–'}</Txt>
            <Txt variant="caption" tone="muted" numberOfLines={1}>{c.label}</Txt>
          </Pressable>
        ))}
      </View>
      {yours > 0 ? (
        <Pressable
          onPress={() => go('/projects')}
          accessibilityRole="button"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 16, borderTopWidth: 1, borderTopColor: t.color.hairline, opacity: pressed ? 0.6 : 1 })}
        >
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.color.brand }} />
          <Txt variant="callout" numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>{yours === 1 ? '1 project needs you' : `${yours} projects need you`}</Txt>
          <ChevronRight size={18} color={t.color.contentMuted} />
        </Pressable>
      ) : null}
    </Card>
  );
}
