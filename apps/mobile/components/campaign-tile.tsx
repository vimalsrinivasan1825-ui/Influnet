/**
 * A campaign as a picture first: the topic's object on a neutral ground, the
 * pay in an ink chip over it, then brand and title in plain text below.
 *
 * Used in Home's rail and in the two-column board on Campaigns, so a campaign
 * looks the same in both.
 */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { tileShadow, useTheme } from '@/lib/theme';
import { formatCount } from '@/lib/format';
import { TILE_BG, campaignArt } from '@/lib/topic-art';
import { PlatformMark } from '@/components/platform-mark';
import { PressableScale, Txt } from '@/components/ui';

export interface TileCampaign {
  id: string;
  title: string;
  categories?: string[] | null;
  platforms?: string[] | null;
  budget_min?: number | null;
  budget_max?: number | null;
  expires_at?: string | null;
  status?: string | null;
  business_user?: { id: string; name: string | null } | null;
}

/** Whole days left to apply. Null when there is no deadline or it has passed. */
export function daysLeft(expiresAt?: string | null): number | null {
  if (!expiresAt) return null;
  const d = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000);
  return d > 0 ? d : null;
}

/** "₹8K", not "₹8.0K". */
const short = (n: number) => formatCount(n).replace('.0', '');

/** Null, never "₹0": an empty money field on paid work reads as "unpaid". */
export function budgetLabel(min?: number | null, max?: number | null): string | null {
  const lo = min && min > 0 ? min : null;
  const hi = max && max > 0 ? max : null;
  if (lo && hi) return lo === hi ? `₹${short(lo)}` : `₹${short(lo)}–${short(hi)}`;
  if (lo) return `₹${short(lo)}+`;
  if (hi) return `Up to ₹${short(hi)}`;
  return null;
}

export function CampaignTile({
  c,
  width,
  showBrand = true,
  work,
  onPress,
}: {
  c: TileCampaign;
  /** Omit to fill the parent. */
  width?: number;
  /** Off on a brand's own list, where every card would repeat its own name. */
  showBrand?: boolean;
  /** Where this creator stands with it: "Applied", "Project started". Said instead of the days left. */
  work?: string | null;
  onPress: () => void;
}) {
  const t = useTheme();
  const art = campaignArt(c.categories, c.id);
  const days = daysLeft(c.expires_at);
  const budget = budgetLabel(c.budget_min, c.budget_max);
  const draft = c.status && c.status !== 'live' ? c.status : null;
  const brand = showBrand ? c.business_user?.name : null;
  const platform = c.platforms?.[0];
  // Only when it is close: a badge on every card stops meaning anything.
  const note = draft ?? work ?? (days != null && days <= 7 ? (days === 1 ? 'Last day' : `${days} days left`) : null);

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[c.title, brand, budget, note].filter(Boolean).join(', ')}
      style={width ? { width } : undefined}
    >
      <View style={[{ aspectRatio: 0.94, borderRadius: 26, backgroundColor: t.color.surfaceCard, alignItems: 'center', justifyContent: 'center' }, tileShadow()]}>
        <Image source={art} contentFit="contain" accessible={false} style={{ width: '58%', height: '58%' }} />
        {note ? (
          <View style={{ position: 'absolute', top: 10, left: 10, height: 25, paddingHorizontal: 9, borderRadius: 13, backgroundColor: work && !draft ? t.color.brand : TILE_BG, justifyContent: 'center' }}>
            <Txt style={{ fontSize: 11.5, lineHeight: 15, fontWeight: '600', textTransform: draft ? 'capitalize' : 'none', ...(work && !draft ? { color: t.color.white } : null) }}>{note}</Txt>
          </View>
        ) : null}
        {platform ? (
          <View style={{ position: 'absolute', top: 10, right: 10 }}>
            <PlatformMark platform={platform} size={25} />
          </View>
        ) : null}
        {budget ? (
          <View style={{ position: 'absolute', left: 10, bottom: 10, height: 29, paddingHorizontal: 11, borderRadius: 15, backgroundColor: t.color.content, justifyContent: 'center' }}>
            <Txt style={{ color: '#fff', fontSize: 13, lineHeight: 17, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{budget}</Txt>
          </View>
        ) : null}
      </View>
      <View style={{ paddingTop: 10, paddingHorizontal: 4, gap: 2 }}>
        <Txt variant="callout" numberOfLines={2} style={{ fontWeight: '600', lineHeight: 20 }}>
          {c.title}
        </Txt>
        {brand ? (
          <Txt variant="footnote" tone="muted" numberOfLines={1}>
            {brand}
          </Txt>
        ) : null}
      </View>
    </PressableScale>
  );
}
