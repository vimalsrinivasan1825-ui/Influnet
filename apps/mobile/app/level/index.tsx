/**
 * Your level: the medal and how far to the next one, stars, badges, how to earn
 * more, and all ten levels. Everything on it comes from lib/level-up.ts.
 */
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronLeft, ChevronRight, FolderPlus, MessageCircle, Plus, Share2, Smartphone, Star, BadgeCheck } from 'lucide-react-native';
import {
  earnRows, levelByNumber, levelCount, levelCountUp, levelProgress, networkName, STARS_NOTE,
  type EarnRow, type StarAction,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { refreshLevelUp, useLevelUp } from '@/lib/level-up';
import { shareLevelUp } from '@/lib/share-level';
import { RoundButton } from '@/components/detail-screen';
import { HomeSection } from '@/components/home-section';
import { Appear, Button, EmptyState, ScreenScroll, Txt, useCountUp } from '@/components/ui';
import { BadgeGrid } from '@/components/level-up/badge-grid';
import { LevelBar } from '@/components/level-up/level-bar';
import { LevelRail } from '@/components/level-up/level-rail';
import { Medal } from '@/components/level-up/medal';
import { PreviewCard, type PreviewItem } from '@/components/level-up/preview-card';
import { StarWeek } from '@/components/level-up/star-week';
import { TintGround } from '@/components/level-up/tint-ground';

const ICON: Record<StarAction, typeof Star> = { open: Smartphone, reply: MessageCircle, verify: BadgeCheck, portfolio: FolderPlus, rated: Star };
/** Where each way to earn is done. Opening the app and being rated have no screen. */
const GO: Partial<Record<StarAction, string>> = { reply: '/requests', verify: '/social-accounts', portfolio: '/portfolio/add' };

function Earn({ row, first }: { row: EarnRow; first: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const Icon = ICON[row.action];
  const href = row.done ? undefined : GO[row.action];
  return (
    <Pressable
      disabled={!href}
      onPress={() => href && router.push(href as never)}
      accessibilityRole={href ? 'button' : undefined}
      accessibilityLabel={`${row.title}, ${row.points} stars. ${row.detail}. ${row.status ?? ''}`}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: 14,
        borderTopWidth: first ? 0 : 1, borderTopColor: t.color.hairline, opacity: pressed ? 0.5 : 1,
      })}
    >
      <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: row.done ? t.color.content : t.color.surface }}>
        {row.done ? <Check size={20} strokeWidth={2.8} color={t.color.white} /> : <Icon size={20} color={t.color.content} />}
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Txt variant="bodyStrong">{row.title}</Txt>
        <Txt variant="footnote" tone="muted">{row.detail}</Txt>
        {row.status ? <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>{row.status}</Txt> : null}
      </View>
      <Txt variant="bodyStrong" tone={row.done ? 'muted' : 'default'}>{row.points}</Txt>
      {href ? <ChevronRight size={16} color={t.color.contentMuted} /> : null}
    </Pressable>
  );
}

export default function LevelScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const l = useLevelUp((s) => s.levelUp);
  const username = useSession((s) => s.profile?.username);
  const [refreshing, setRefreshing] = useState(false);
  const [past, setPast] = useState(false);
  const [open, setOpen] = useState<PreviewItem | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const followers = useCountUp(l?.followers ?? 0, 900);

  useFocusEffect(useCallback(() => void refreshLevelUp(), []));

  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const here = levelByNumber(l?.level);
  const progress = here && l ? levelProgress(here.level, l.followers) : null;
  const counted = l?.accounts.filter((a) => a.counts_for_level && a.followers) ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll
        padded={false}
        refreshing={refreshing}
        onScroll={(e) => {
          const next = e.nativeEvent.contentOffset.y > 250;
          if (next !== past) setPast(next);
        }}
        onRefresh={async () => {
          setRefreshing(true);
          await refreshLevelUp();
          setRefreshing(false);
        }}
      >
        {!l ? (
          <View style={{ paddingTop: insets.top + 90, paddingHorizontal: t.spacing.screen }}>
            <EmptyState title="Levels are not available right now" body="Pull down to try again in a little while." />
          </View>
        ) : (
          <>
            <View style={{ paddingTop: insets.top + 34, paddingBottom: 44, alignItems: 'center' }}>
              <TintGround tint={here?.tint ?? [t.color.surfaceMuted, t.color.hairlineStrong]} curve={30} glow={{ x: 0.5, y: 0.5 }} />
              <Medal level={here?.key ?? 'debut'} size={228} locked={!here} alive spins />
              <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>{here ? `Level ${here.level} of 10` : 'No level yet'}</Txt>
              <Txt variant="display" center accessibilityRole="header">{here?.name ?? 'Find out your level'}</Txt>
              <Txt variant="body" tone="soft" center style={{ marginTop: 4, paddingHorizontal: t.spacing['3xl'] }}>
                {here?.line ?? 'Verify an account and your followers there decide your level.'}
              </Txt>
            </View>

            <View style={{ paddingHorizontal: t.spacing.screen, gap: t.spacing.md }}>
              {here && progress ? (
                <Appear index={0}>
                  <View style={{ gap: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                      <View>
                        <Txt variant="title1" style={{ fontVariant: ['tabular-nums'] }}>{levelCount(followers)}</Txt>
                        <Txt variant="footnote" tone="muted">followers</Txt>
                      </View>
                      {progress.next ? (
                        <Pressable
                          onPress={() => setOpen({ level: progress.next! })}
                          hitSlop={10}
                          accessibilityRole="button"
                          accessibilityLabel={`Next level, ${progress.next.name}`}
                        >
                          <Medal level={progress.next.key} size={46} locked />
                        </Pressable>
                      ) : null}
                    </View>
                    <LevelBar fraction={progress.fraction} colors={[here.tint[1], (progress.next ?? here).tint[1]]} height={14} />
                    {progress.next ? (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                        <Txt variant="footnote" tone="muted">{levelCount(here.floor)}</Txt>
                        <Txt variant="footnote" tone="soft" center style={{ flex: 1 }}>
                          <Txt variant="footnote" style={{ fontWeight: '800' }}>{levelCountUp(progress.toGo)} more</Txt> to {progress.next.name}
                        </Txt>
                        <Txt variant="footnote" tone="muted">{levelCount(progress.next.floor)}</Txt>
                      </View>
                    ) : null}
                    {counted.length > 1 ? (
                      <Txt variant="footnote" tone="muted">
                        {counted.map((a) => `${networkName(a.platform)} ${levelCount(a.followers ?? 0)}`).join('  ·  ')}
                      </Txt>
                    ) : null}
                  </View>
                </Appear>
              ) : null}
              <Button
                label={here ? 'Add another account' : 'Verify an account'}
                variant={here ? 'secondary' : 'primary'}
                icon={<Plus size={18} color={here ? t.color.content : t.color.white} />}
                onPress={() => router.push('/social-accounts')}
                style={{ marginTop: t.spacing.sm }}
              />

              <Appear index={1}><StarWeek levelUp={l} onHistory={() => router.push('/level/stars' as never)} /></Appear>

              <Appear index={2}>
                <HomeSection title={`Your badges, ${l.badges.length} of 6`} />
                <BadgeGrid levelUp={l} onOpen={(badge) => setOpen({ badge })} />
              </Appear>

              <Appear index={3}>
                <HomeSection title="Earn stars" />
                {earnRows(l).map((row, i) => <Earn key={row.title} row={row} first={i === 0} />)}
                <Txt variant="footnote" tone="muted" style={{ marginTop: 6 }}>{STARS_NOTE}</Txt>
              </Appear>

              <Appear index={4}>
                <HomeSection title="All levels" />
                <LevelRail level={l.level} onOpen={(level) => setOpen({ level })} />
              </Appear>
            </View>
          </>
        )}
      </ScreenScroll>

      {/* A white bar once the medal has scrolled away, as on components/detail-screen.tsx. */}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 16,
          flexDirection: 'row', alignItems: 'center', gap: 10,
          backgroundColor: past ? t.color.surfaceCard : 'transparent',
          borderBottomWidth: 1, borderBottomColor: past ? t.color.hairline : 'transparent',
        }}
      >
        <RoundButton label="Back" onPress={back}><ChevronLeft size={22} color={t.color.content} /></RoundButton>
        <View pointerEvents="none" style={{ flex: 1 }}>
          {past ? <Txt variant="title3" center numberOfLines={1}>{here?.name ?? 'Your level'}</Txt> : null}
        </View>
        {here && username ? (
          <RoundButton label="Share your level" onPress={() => void shareLevelUp(username, { level: here.level })}>
            <Share2 size={19} color={t.color.content} />
          </RoundButton>
        ) : (
          <View style={{ width: 44 }} />
        )}
      </View>

      {l && open ? <PreviewCard item={open} levelUp={l} onClose={close} /> : null}
    </View>
  );
}
