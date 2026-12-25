/**
 * "You're at Level 3": the card that meets a creator when they open the app.
 * Once a day, on Home only (openCardDue in @influnet/core). Without a level it
 * invites them to find theirs.
 */
import { useCallback, useEffect } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { levelByNumber, levelCount, levelCountUp, levelProgress, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { levelCardShown, useLevelUp } from '@/lib/level-up';
import { Button, Txt } from '@/components/ui';
import { LevelBar } from './level-bar';
import { StarCount } from './level-card';
import { Medal } from './medal';
import { MedalPopup } from './medal-popup';
import { StarDays } from './star-days';
import { TintGround } from './tint-ground';

export function OpenCard({ levelUp, onClose }: { levelUp: LevelUp; onClose: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const toast = useLevelUp((s) => s.toast);
  const clearToast = useLevelUp((s) => s.clearToast);
  const here = levelByNumber(levelUp.level);
  const { next, fraction, toGo } = here ? levelProgress(here.level, levelUp.followers) : { next: null, fraction: 0, toGo: 0 };

  useEffect(() => {
    levelCardShown();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  const leave = useCallback(() => {
    // The card has already said it, so the "+1 star" pill does not repeat it.
    if (toast) clearToast(toast.id);
    onClose();
  }, [toast, clearToast, onClose]);

  return (
    <MedalPopup
      onClose={leave}
      medal={<View pointerEvents="none"><Medal level={here?.key ?? 'debut'} size={176} locked={!here} alive /></View>}
      ground={<TintGround tint={here?.tint ?? [t.color.surfaceMuted, t.color.hairlineStrong]} curve={22} />}
      head={
        <>
          <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>{here ? `You're at Level ${here.level}` : 'No level yet'}</Txt>
          <Txt variant="display" center numberOfLines={1} adjustsFontSizeToFit>{here?.name ?? 'Find out your level'}</Txt>
          <Txt variant="body" tone="soft" center style={{ marginTop: 2, marginBottom: t.spacing.sm }}>
            {here?.line ?? 'Verify an account and your followers there decide your level.'}
          </Txt>
        </>
      }
    >
      <StarDays week={levelUp.week} />
      {here ? (
        <View style={{ gap: 9 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Txt variant="bodyStrong">{levelCount(levelUp.followers)} followers</Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {toast ? <Txt variant="footnote" tone="muted">+{toast.points} {toast.points === 1 ? 'star' : 'stars'}</Txt> : null}
              <StarCount total={levelUp.stars.total} />
            </View>
          </View>
          <LevelBar fraction={fraction} colors={[here.tint[1], (next ?? here).tint[1]]} delay={500} />
          {next ? (
            <Txt variant="footnote" tone="soft">
              <Txt variant="footnote" style={{ fontWeight: '800' }}>{levelCountUp(toGo)} more</Txt> to {next.name}
            </Txt>
          ) : null}
        </View>
      ) : null}
      <Button
        label={here ? 'See my level' : 'Verify an account'}
        onPress={() => {
          leave();
          router.push((here ? '/level' : '/social-accounts') as never);
        }}
      />
    </MedalPopup>
  );
}
