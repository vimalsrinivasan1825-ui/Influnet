/**
 * What stands under the name in the side menu: a creator's level with their
 * badges below it, or a business's own numbers. And the pale ground behind both.
 */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Href } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { badgeInfo, levelByNumber, LEVELS, type LevelUp } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { toConversationRows, type RawConversation, type RawConversationProject } from '@/lib/conversations';
import { fetchShared, isFetchFresh, peekFetchCache } from '@/lib/fetch-cache';
import type { HomePayload } from '@/lib/home-model';
import { useSession } from '@/lib/session';
import { useSideMenu } from '@/lib/use-side-menu';
import { useTheme } from '@/lib/theme';
import { Card, Txt } from '@/components/ui';
import { Medal } from './level-up/medal';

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

/** The level badge large, and every other badge they hold small below it. */
export function BadgesCard({ levelUp, width, paused, onPress }: { levelUp: LevelUp; width: number; paused: boolean; onPress: () => void }) {
  const t = useTheme();
  const level = levelByNumber(levelUp.level) ?? LEVELS[0];
  const held = levelUp.badges.filter((b) => badgeInfo(b.key));
  const names = held.map((b) => badgeInfo(b.key)!.name);
  const inner = width - 32;
  // Six is the most there can be, and they stay on one line on every phone.
  const small = Math.min(46, Math.floor((inner - 6 * (held.length - 1)) / Math.max(1, held.length)));
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${level.name}, level ${level.level} of ${LEVELS.length}. ${names.length ? `Badges: ${names.join(', ')}` : 'No other badges yet'}. See your badges`}
      style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
    >
      <Card style={{ padding: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Medal level={level.key} size={inner < 230 ? 88 : 108} alive paused={paused} />
          <View style={{ flex: 1 }}>
            <Txt variant="footnote" tone="muted">Level {level.level} of {LEVELS.length}</Txt>
            <Txt variant="title2" numberOfLines={2} style={{ fontWeight: '700' }}>{level.name}</Txt>
          </View>
          <ChevronRight size={18} color={t.color.contentMuted} />
        </View>
        <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: t.color.hairline }}>
          {held.length ? (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {held.map((b) => <Medal key={b.key} badge={b.key} size={small} />)}
            </View>
          ) : (
            <Txt variant="footnote" tone="muted">Your other badges will show here. See how to earn them.</Txt>
          )}
        </View>
      </Card>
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
      <View style={{ flexDirection: 'row', paddingVertical: 6 }}>
        {cells.map((c, i) => (
          <Pressable
            key={c.label}
            onPress={() => go(c.href)}
            accessibilityRole="button"
            accessibilityLabel={`${c.value ?? 'Unknown'} ${i ? `${c.label.toLowerCase()} projects` : 'connections'}`}
            style={({ pressed }) => ({ flex: i ? 1 : 1.25, alignItems: 'center', paddingVertical: 10, borderLeftWidth: i ? 1 : 0, borderLeftColor: t.color.hairline, opacity: pressed ? 0.6 : 1 })}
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
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingHorizontal: 16, borderTopWidth: 1, borderTopColor: t.color.hairline, opacity: pressed ? 0.6 : 1 })}
        >
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.color.brand }} />
          <Txt variant="callout" numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>{yours === 1 ? '1 project needs you' : `${yours} projects need you`}</Txt>
          <ChevronRight size={18} color={t.color.contentMuted} />
        </Pressable>
      ) : null}
    </Card>
  );
}
