/** What a brand sees of a creator who applied: level, rating, usual reply time and
 *  badges. Draws only what is known; a new creator gets their level and no zeros. */
import { View } from 'react-native';
import { Clock, Star } from 'lucide-react-native';
import { badgeInfo, levelByNumber, replyBand, type PublicLevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';
import { Medal } from './medal';

export function CreatorProof({ levelUp }: { levelUp: PublicLevelUp | null | undefined }) {
  const t = useTheme();
  if (!levelUp) return null;
  const level = levelByNumber(levelUp.level);
  const reply = replyBand(levelUp.reply_minutes);
  const badges = levelUp.badges.filter((k) => badgeInfo(k));
  if (!level && !reply && levelUp.rating == null && !badges.length) return null;

  return (
    <View style={{ borderRadius: t.radii.md, backgroundColor: level?.tint[0] ?? t.color.surfaceMuted, padding: t.spacing.md, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
      {level ? <Medal level={level.key} size={58} style={{ margin: -4 }} /> : null}
      <View style={{ flex: 1, gap: 4 }}>
        {level ? (
          <Txt variant="bodyStrong">
            {level.name} <Txt variant="footnote" tone="muted">Level {level.level}</Txt>
          </Txt>
        ) : null}
        {levelUp.rating != null ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Star size={13} color={t.color.content} fill={t.color.content} />
            <Txt variant="footnote" tone="soft">
              {levelUp.rating} of 5 from {levelUp.rating_count} {levelUp.rating_count === 1 ? 'review' : 'reviews'}
            </Txt>
          </View>
        ) : null}
        {reply ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Clock size={13} color={t.color.content} />
            <Txt variant="footnote" tone="soft">Usually replies {reply.charAt(0).toLowerCase() + reply.slice(1)}</Txt>
          </View>
        ) : null}
        {badges.length ? (
          <View
            accessible
            accessibilityLabel={`Badges: ${badges.map((k) => badgeInfo(k)!.name).join(', ')}`}
            style={{ flexDirection: 'row', gap: 4, marginTop: 2 }}
          >
            {badges.map((k) => <Medal key={k} badge={k} size={26} />)}
          </View>
        ) : null}
      </View>
    </View>
  );
}
