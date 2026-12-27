/**
 * The first-run state: what Home shows an account that has no data yet.
 *
 * ── THE PROBLEM THIS SOLVES ───────────────────────────────────────────
 *
 * A brand-new account reaches Home with nothing: no projects, no requests, no
 * views, no money. Rendered literally, that is a headline saying "you're all
 * caught up", an empty pipeline, and a grid of six bold zeros. Every one of
 * those statements is true and the screen as a whole is a lie — it tells
 * someone on day one that they have arrived at the end of something, when they
 * have arrived at the beginning.
 *
 * Worse, it is unactionable. Nothing on that screen says what makes the numbers
 * move, so the honest reading is "this product does not work yet" and the
 * honest response is to close it.
 *
 * ── WHAT REPLACES IT, AND THE REASONING ───────────────────────────────
 *
 * One slide in Home's top: how far along the path they are, and the next step.
 *
 *  1. **It starts already partly done.** "Account created" is ticked before they
 *     do anything; people finish things they have started.
 *  2. **One action.** Only the next step is named, with how many there are, so
 *     the end is in sight.
 *  3. **Steps are named by their payoff.** "Brands filter for the badge" is a
 *     reason; "verify your Instagram" is a chore.
 *
 * It disappears once every step is done.
 */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import type { ImageSourcePropType } from 'react-native';
import { useTheme } from '@/lib/theme';
import { HOME_SCENE } from '@/lib/home-art';
import { ART } from '@/lib/topic-art';
import type { HeroSlide } from '@/components/home-hero';
import { Txt } from '@/components/ui';
import { PressableScale } from '@/components/ui/motion';

export interface SetupStep {
  key: string;
  /** The action, in the imperative. Short enough to be a button label. */
  label: string;
  /** What it gets them. Never a restatement of the label. */
  payoff: string;
  done: boolean;
  href: string;
}

/**
 * Build the checklist from what Home already knows.
 *
 * Every step is derived from a field the endpoint already returns — nothing
 * here triggers a second fetch, because this card renders at the slowest
 * moment in the product's life: first launch, cold cache, unknown network.
 *
 * A field we cannot read counts the step as NOT done. That is the right way
 * round: prompting someone to do something they have already done costs one
 * confused tap, while wrongly marking it complete strands them on a checklist
 * that will never finish.
 */
export function buildSetupSteps({
  isCreator,
  hasBio,
  hasNiche,
  hasSocial,
  verified,
  approved,
  hasActivity,
}: {
  isCreator: boolean;
  hasBio: boolean;
  hasNiche: boolean;
  hasSocial: boolean;
  verified: boolean;
  approved: boolean;
  /** Any request or project, ever — the step that means "you're actually using it". */
  hasActivity: boolean;
}): SetupStep[] {
  // Ticked from the start, on purpose. See note 1 above.
  const created: SetupStep = {
    key: 'account',
    label: 'Account created',
    payoff: "You're on Influnet — that part's done.",
    done: true,
    href: '/profile',
  };

  if (isCreator) {
    return [
      created,
      {
        key: 'profile',
        label: 'Finish your profile',
        payoff: 'A bio and a niche are what brands search on.',
        done: hasBio && hasNiche,
        href: '/edit-profile',
      },
      {
        key: 'social',
        label: 'Connect a channel',
        payoff: 'Your real reach, pulled in automatically.',
        done: hasSocial,
        href: '/social-accounts',
      },
      {
        key: 'verify',
        label: 'Get verified',
        payoff: 'Brands filter for the badge before they ever message.',
        done: verified,
        href: '/verification',
      },
      {
        key: 'first',
        label: 'Land your first collab',
        payoff: 'Browse open campaigns and apply to one that fits.',
        done: hasActivity,
        href: '/campaigns',
      },
    ];
  }

  return [
    created,
    {
      key: 'profile',
      label: 'Finish your business profile',
      payoff: 'Creators check who is asking before they reply.',
      done: hasBio,
      href: '/edit-profile',
    },
    {
      key: 'approved',
      label: 'Get approved',
      payoff: 'Approval is what unlocks messaging creators directly.',
      done: approved,
      href: '/profile',
    },
    {
      key: 'first',
      label: 'Post your first campaign',
      payoff: 'Let the right creators come to you.',
      done: hasActivity,
      href: '/campaigns/new',
    },
  ];
}

/** The picture on the slide, by the step it is asking for. */
const SCENE: Record<string, ImageSourcePropType> = {
  profile: HOME_SCENE.profile,
  social: ART.camera,
  verify: ART.badge,
  first: ART.megaphone,
};
/** A business sees the brand's side of the same scenes. */
const BUSINESS_SCENE: Record<string, ImageSourcePropType> = {
  profile: HOME_SCENE.profile,
  approved: ART.badge,
  first: ART.search,
};

/** The next step, as a slide in Home's top. Null once every step is done. */
export function setupSlide(steps: SetupStep[], isCreator: boolean, open: (href: string) => void): { step: string; slide: HeroSlide } | null {
  const next = steps.find((s) => !s.done);
  if (!next) return null;
  const last = next.key === 'first';
  const slide: HeroSlide = {
    key: 'setup',
    art: (isCreator ? null : BUSINESS_SCENE[next.key]) ?? SCENE[next.key] ?? SCENE.verify,
    title: last ? (isCreator ? 'Apply to a campaign' : 'Post a campaign') : next.label,
    body: `Step ${steps.indexOf(next) + 1} of ${steps.length} to your first ${isCreator ? 'collab' : 'creator'}`,
    button: last ? (isCreator ? 'See campaigns' : 'Create one') : next.key === 'approved' ? 'Open profile' : 'Start',
    onPress: () => open(next.href),
  };
  return { step: next.key, slide };
}

/** Shown instead of the campaign rail while there is nothing on it. */
export function HomeBrowseCampaigns({ isCreator }: { isCreator: boolean }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <PressableScale
      onPress={() => router.push((isCreator ? '/campaigns' : '/campaigns/new') as never)}
      accessibilityRole="button"
      accessibilityLabel={isCreator ? 'Browse open campaigns' : 'Post a campaign'}
      style={{ marginTop: t.spacing.xl }}
    >
      <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: 28, padding: 20, minHeight: 148, justifyContent: 'center' }, t.shadows.card]}>
        <View style={{ width: '60%', gap: 5 }}>
          <Txt variant="title2">{isCreator ? 'Find paid work' : 'Let creators come to you'}</Txt>
          <Txt variant="footnote" tone="soft">
            {isCreator ? 'Brands post campaigns here. Apply to one that fits you.' : 'Post a brief and creators apply to it.'}
          </Txt>
          <View style={{ alignSelf: 'flex-start', marginTop: 9, height: 36, paddingHorizontal: 15, borderRadius: 18, backgroundColor: t.color.content, justifyContent: 'center' }}>
            <Txt variant="footnote" style={{ fontWeight: '700', color: t.color.white }}>{isCreator ? 'Browse campaigns' : 'Post a campaign'}</Txt>
          </View>
        </View>
        <Image source={ART.megaphone} contentFit="contain" accessible={false} style={{ position: 'absolute', right: 10, bottom: 12, width: 128, height: 128 }} />
      </View>
    </PressableScale>
  );
}
