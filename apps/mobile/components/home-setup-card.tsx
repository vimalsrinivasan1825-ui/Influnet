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
 * One picture card for the next step, and the rest of the path as a row of
 * small tiles under it:
 *
 *  1. **It starts already partly done.** "Account created" is ticked before they
 *     do anything; people finish things they have started.
 *  2. **One action.** Only the next step has a button. The others stay visible,
 *     so the end is in sight.
 *  3. **Steps are named by their payoff.** "Brands filter for the badge" is a
 *     reason; "verify your Instagram" is a chore.
 *
 * It disappears once every step is done.
 */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import type { ImageSourcePropType } from 'react-native';
// gesture-handler's ScrollView, so a horizontal drag beats the tab swipe.
import { ScrollView } from 'react-native-gesture-handler';
import { ArrowRight, Check } from 'lucide-react-native';
import { liftShadow, tileShadow, useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { Button, TopBlush, Txt } from '@/components/ui';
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

/** The scene on the next-step card, and the object on its small tile. */
const STEP_ART: Record<string, { scene: ImageSourcePropType; object: ImageSourcePropType }> = {
  account: { scene: require('@/assets/onboarding/v3/il-su1.png'), object: ART.gift },
  profile: { scene: require('@/assets/onboarding/v3/il-su2.png'), object: ART.camera },
  social: { scene: require('@/assets/onboarding/v3/il-soc.png'), object: ART.chat },
  verify: { scene: require('@/assets/onboarding/v3/il-su4.png'), object: ART.search },
  first: { scene: require('@/assets/onboarding/v3/illus-collab.png'), object: ART.megaphone },
};
/** A business sees the brand's side of the same scenes. */
const BUSINESS_SCENE: Record<string, ImageSourcePropType> = {
  profile: require('@/assets/onboarding/v3/il-auth-b.png'),
  approved: require('@/assets/onboarding/v3/il-ob1.png'),
  first: require('@/assets/onboarding/v3/il-role-b.png'),
};

export function HomeSetupCard({ steps, isCreator }: { steps: SetupStep[]; isCreator: boolean }) {
  const t = useTheme();
  const router = useRouter();

  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  if (!next) return null;

  const look = STEP_ART[next.key] ?? STEP_ART.verify;
  const scene = (isCreator ? null : BUSINESS_SCENE[next.key]) ?? look.scene;

  return (
    <View style={{ gap: t.spacing.xl }}>
      <View style={[{ backgroundColor: t.color.content, borderRadius: 32, padding: 20 }, liftShadow('17,17,20', 2)]}>
        <View
          accessibilityLabel={`${doneCount} of ${steps.length} steps done`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
        >
          {steps.map((s, i) => (
            <View key={s.key} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i < doneCount ? t.color.brand2 : 'rgba(255,255,255,0.18)' }} />
          ))}
          <Txt variant="caption" style={{ marginLeft: 8, fontWeight: '700', color: t.color.white }}>
            {doneCount}/{steps.length}
          </Txt>
        </View>

        {/* The drawing has black line work, so it needs a white window. */}
        <View style={{ marginTop: 16, borderRadius: 22, backgroundColor: t.color.white, paddingTop: 14, paddingHorizontal: 14 }}>
          <Image source={scene} contentFit="contain" contentPosition="bottom" accessible={false} style={{ width: '100%', height: 184 }} />
        </View>

        <Txt variant="title1" style={{ marginTop: 18, color: t.color.white }}>
          {next.label}
        </Txt>
        <Txt variant="callout" style={{ marginTop: 4, marginBottom: 18, color: 'rgba(255,255,255,0.72)' }}>
          {next.payoff}
        </Txt>
        <Button
          variant="brand"
          label={next.key === 'first' ? (isCreator ? 'See open campaigns' : 'Create a campaign') : next.label}
          onPress={() => router.push(next.href as never)}
          icon={<ArrowRight size={17} color={t.color.white} />}
          iconPosition="right"
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -t.spacing.screen, marginTop: -6 }}
        contentContainerStyle={{ paddingHorizontal: t.spacing.screen, gap: 12, paddingTop: 6 }}
      >
        {/* What is left first; what is done after it. */}
        {[...steps.filter((s) => !s.done && s !== next), ...steps.filter((s) => s.done)].map((s) => {
          const a = STEP_ART[s.key] ?? STEP_ART.verify;
          return (
            <PressableScale
              key={s.key}
              onPress={() => router.push(s.href as never)}
              accessibilityRole="button"
              accessibilityLabel={`${s.label}, ${s.done ? 'done' : 'to do'}`}
              style={{ width: 132 }}
            >
              <View style={[{ height: 92, borderRadius: 24, backgroundColor: t.color.surfaceCard, alignItems: 'center', justifyContent: 'center' }, tileShadow()]}>
                <Image source={a.object} contentFit="contain" accessible={false} style={{ width: 56, height: 56 }} />
                {s.done ? (
                  <View style={{ position: 'absolute', top: 9, right: 9, width: 22, height: 22, borderRadius: 11, backgroundColor: t.color.content, alignItems: 'center', justifyContent: 'center' }}>
                    <Check size={13} color="#fff" strokeWidth={3} />
                  </View>
                ) : null}
              </View>
              <Txt variant="footnote" numberOfLines={2} style={{ marginTop: 8, paddingHorizontal: 2, fontWeight: '700', color: s.done ? t.color.contentMuted : t.color.content }}>
                {s.label}
              </Txt>
            </PressableScale>
          );
        })}
      </ScrollView>
    </View>
  );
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
        <TopBlush radius={28} />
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
