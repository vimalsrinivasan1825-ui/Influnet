import { Platform, Share } from 'react-native';
import { badgeInfo, levelByNumber, type BadgeKey } from '@influnet/core';
import { publicProfileUrl } from './site';

/** Share the level or badge with the creator's profile link. */
export async function shareLevelUp(username: string | null | undefined, what: { level?: number | null; badge?: BadgeKey }): Promise<void> {
  if (!username) return;
  const level = levelByNumber(what.level);
  const text = what.badge
    ? `I just earned the ${badgeInfo(what.badge)?.name} badge on Influnet. Come see my work.`
    : `I'm ${level?.name} on Influnet, level ${level?.level} of 10. Come see my work.`;
  const url = publicProfileUrl(username);
  // iOS appends `url` itself; sending it in both fields repeats the link.
  await Share.share(Platform.OS === 'ios' ? { message: text, url } : { message: `${text} ${url}` }).catch(() => {});
}
