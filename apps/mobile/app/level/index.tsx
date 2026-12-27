/**
 * Your level: the medal and how far to the next one, stars, badges, how to earn
 * more, and all ten levels. Everything on it comes from lib/level-up.ts.
 */
import { useCallback, useRef, useState } from 'react';
import { Pressable, View, type ScrollView } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowDown, Check, ChevronLeft, ChevronRight, Plus, Share2 } from 'lucide-react-native';
import {
  earnRows, levelByNumber, levelCount, levelCountUp, levelDay, levelProgress, networkName, STARS_NOTE,
  type EarnRow,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { refreshLevelUp, useLevelUp } from '@/lib/level-up';
import { shareLevelUp } from '@/lib/share-level';
import { STAR_ICON } from '@/lib/level-up-art';
import { RoundButton } from '@/components/detail-screen';
import { HomeSection } from '@/components/home-section';
import { Appear, Button, EmptyState, ScreenScroll, Txt, useCountUp } from '@/components/ui';
import { BadgeGrid } from '@/components/level-up/badge-grid';
import { LevelBar } from '@/components/level-up/level-bar';
import { LevelRail } from '@/components/level-up/level-rail';
import { Medal, MedalFlight } from '@/components/level-up/medal';
import { PreviewCard, type PreviewItem } from '@/components/level-up/preview-card';
import { StarWeek } from '@/components/level-up/star-week';
import { TintGround } from '@/components/level-up/tint-ground';

function Earn({ row, first, onOpen }: { row: EarnRow; first: boolean; onOpen: () => void }) {
  const t = useTheme();
  const Icon = STAR_ICON[row.action];
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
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
      <ChevronRight size={16} color={t.color.contentMuted} />
    </Pressable>
  );
}

export default function LevelScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const l = useLevelUp((s) => s.levelUp);
  const username = useSession((s) => s.profile?.username);
  /** `stars` opens the star card; `earn` and `badges` land on that section. */
  const { show } = useLocalSearchParams<{ show?: string }>();
  const [refreshing, setRefreshing] = useState(false);
  const [past, setPast] = useState(false);
  const [open, setOpen] = useState<PreviewItem | null>(show === 'stars' ? { stars: true } : null);
  const close = useCallback(() => setOpen(null), []);
  const scroller = useRef<ScrollView>(null);
  /** Where the badges start: the list's own top, plus theirs inside it. */
  const listY = useRef(0);
  const badgesY = useRef(0);
  const landed = useRef(false);
  /** Once, when the section it was opened for has its place. */
  const land = (y: number) => {
    if (landed.current) return;
    landed.current = true;
    setTimeout(() => scroller.current?.scrollTo({ y: listY.current + y - insets.top - 58, animated: true }), 420);
  };
  const seeBadges = () => scroller.current?.scrollTo({ y: listY.current + badgesY.current - insets.top - 58, animated: true });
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
        scroller={scroller}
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
            {/* Above the list, so the medal passes over it on its way in. */}
            <View style={{ paddingTop: insets.top + 34, paddingBottom: 44, alignItems: 'center', zIndex: 1 }}>
              <TintGround tint={here?.tint ?? [t.color.surfaceMuted, t.color.hairlineStrong]} curve={30} glow={{ x: 0.5, y: 0.5 }} />
              <MedalFlight y={insets.top + 34 + 114} size={228}>
                <Medal level={here?.key ?? 'debut'} size={228} locked={!here} alive spins flies />
              </MedalFlight>
              <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>{here && l ? [`Level ${here.level} of 10`, levelDay(l, here.level) && `since ${levelDay(l, here.level)}`].filter(Boolean).join(' · ') : 'No level yet'}</Txt>
              <Txt variant="display" center accessibilityRole="header">{here?.name ?? 'Find out your level'}</Txt>
              <Txt variant="body" tone="soft" center style={{ marginTop: 4, paddingHorizontal: t.spacing['3xl'] }}>
                {here?.line ?? 'Verify an account and your followers there decide your level.'}
              </Txt>
              <Button
                label="See all badges"
                size="md"
                // One dark button on a screen: with no level yet that is "Verify an account".
                variant={here ? 'primary' : 'secondary'}
                icon={<ArrowDown size={17} color={here ? t.color.white : t.color.content} />}
                iconPosition="right"
                onPress={seeBadges}
                style={{ marginTop: t.spacing.lg, alignSelf: 'center' }}
              />
            </View>

            <View onLayout={(e) => { listY.current = e.nativeEvent.layout.y; }} style={{ paddingHorizontal: t.spacing.screen, gap: t.spacing.md }}>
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

              <Appear index={1}><StarWeek levelUp={l} onOpen={() => setOpen({ stars: true })} onHistory={() => router.push('/level/stars' as never)} /></Appear>

              <View onLayout={(e) => { if (show === 'earn') land(e.nativeEvent.layout.y); }}><Appear index={2}>
                <HomeSection title="Earn stars" />
                {earnRows(l).map((row, i) => <Earn key={row.title} row={row} first={i === 0} onOpen={() => setOpen({ earn: row })} />)}
                <Txt variant="footnote" tone="muted" style={{ marginTop: 6 }}>{STARS_NOTE}</Txt>
              </Appear></View>

              {/* Badges, then levels, last: "See all badges" lands here with both in view. */}
              <View onLayout={(e) => { badgesY.current = e.nativeEvent.layout.y; if (show === 'badges') land(badgesY.current); }}>
                <Appear index={3}>
                  <HomeSection title={`Your badges, ${l.badges.length} of 6`} />
                  <BadgeGrid levelUp={l} onOpen={(badge) => setOpen({ badge })} />
                </Appear>
              </View>

              <Appear index={4}>
                <HomeSection title="All levels" />
                <LevelRail levelUp={l} onOpen={(level) => setOpen({ level })} />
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
