/**
 * The one thing to do next — Home's lead card (mobile v3).
 *
 * White, with an ink progress bar and exactly one accent button, which is the
 * only accent button on the screen. The previous version was a solid pink
 * block with two more pink cards stacked behind it: the accent covered a third
 * of the screen, so nothing inside the card could stand out from it.
 *
 * Two callers:
 *  - a project whose next step is yours (`YourMoveHero`)
 *  - with no such project, the most pressing item from the inbox — a request, a
 *    proposal, an unread message (`NextUpHero`)
 */
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { timeAgo } from '@/lib/format';
import { ProjectIcon } from '@/components/project-cover';
import { Button, ProgressBar, SlideToConfirm, Txt } from '@/components/ui';

function HeroShell({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: t.color.surfaceCard,
          borderRadius: t.radii.xl,
          borderWidth: 1,
          borderColor: t.color.hairline,
          padding: 20,
          gap: 18,
        },
        t.shadows.card,
      ]}
    >
      {children}
    </View>
  );
}

function HeroTag({ label }: { label: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: t.color.brand2 }} />
      <Txt variant="footnote" style={{ fontWeight: '700' }}>
        {label}
      </Txt>
    </View>
  );
}

export function YourMoveHero({
  projectId,
  action,
  title,
  partner,
  stageLabel,
  stageIndex,
  stageTotal,
  idleDays,
  onPress,
  onSignOff,
  theirSignoffAt,
}: {
  projectId: string;
  action: string;
  title: string;
  partner: string;
  stageLabel: string;
  stageIndex: number;
  stageTotal: number;
  /** Days with no activity, when that is long enough to be worth saying. */
  idleDays?: number;
  onPress: () => void;
  /**
   * Present only when the pending step IS a sign-off (a mutual sign-off stage
   * that isn't a payment gate). Resolves to an error message, or null on
   * success. The server still enforces the stage's checklist, so a refusal
   * comes back here as text rather than the slide silently doing nothing.
   */
  onSignOff?: () => Promise<string | null>;
  /** When the partner signed this stage, if they have — "Arjun signed 2h ago". */
  theirSignoffAt?: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useTheme();

  const signedNote =
    onSignOff && theirSignoffAt
      ? `${partner.split(/\s+/)[0] || partner} signed ${timeAgo(theirSignoffAt)}. Your turn.`
      : null;

  return (
    <HeroShell>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Your move: ${action}. ${title} with ${partner}. Stage ${stageIndex + 1} of ${stageTotal}.`}
        style={({ pressed }) => ({ gap: 18, opacity: pressed ? 0.7 : 1 })}
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
          <ProjectIcon title={title} seed={projectId} size={60} />
          <View style={{ flex: 1, gap: 4 }}>
            <HeroTag label="Your move" />
            <Txt variant="title2" numberOfLines={3}>
              {action}
            </Txt>
            <Txt variant="footnote" tone="muted" numberOfLines={1}>
              {partner} · {title}
            </Txt>
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Txt variant="caption" tone="soft" numberOfLines={1} style={{ flex: 1 }}>
              {stageLabel}
            </Txt>
            <Txt
              variant="caption"
              style={{ color: idleDays ? t.color.warn : t.color.contentMuted }}
            >
              {idleDays ? `${idleDays} days quiet` : `Stage ${stageIndex + 1} of ${stageTotal}`}
            </Txt>
          </View>
          <ProgressBar
            progress={(stageIndex + 1) / stageTotal}
            color={t.color.content}
            style={{ height: 6, backgroundColor: t.color.hairline }}
          />
        </View>
      </Pressable>

      {onSignOff ? (
        <View style={{ gap: 12 }}>
          {signedNote ? (
            <Txt variant="footnote" tone="soft" style={{ fontWeight: '600' }}>
              {signedNote}
            </Txt>
          ) : null}
          <SlideToConfirm
            label="Slide to sign off"
            busy={busy}
            onConfirm={async () => {
              setBusy(true);
              setError(null);
              const message = await onSignOff();
              setBusy(false);
              if (message) setError(message);
            }}
          />
          {error ? (
            <Txt variant="footnote" tone="danger">
              {error}
            </Txt>
          ) : null}
          {/* The card opens the project too, but nothing on it says so while the
              slider is the visible action. */}
          <Pressable
            onPress={onPress}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Open ${title}`}
            style={({ pressed }) => ({ alignSelf: 'center', paddingVertical: 4, opacity: pressed ? 0.5 : 1 })}
          >
            <Txt variant="footnote" style={{ fontWeight: '700' }}>
              Open project
            </Txt>
          </Pressable>
        </View>
      ) : (
        <Button
          variant="brand"
          label="Open project"
          onPress={onPress}
          icon={<ArrowRight size={18} color={t.color.white} />}
          iconPosition="right"
        />
      )}
    </HeroShell>
  );
}

export function NextUpHero({
  title,
  body,
  icon,
  button,
  onPress,
}: {
  title: string;
  body: string;
  icon: ReactNode;
  button: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <HeroShell>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View
          style={{
            width: 60,
            height: 60,
            borderRadius: 18,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.color.brandSoft,
          }}
        >
          {icon}
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <HeroTag label="Next up" />
          <Txt variant="title2" numberOfLines={2}>
            {title}
          </Txt>
          <Txt variant="footnote" tone="muted">
            {body}
          </Txt>
        </View>
      </View>
      <Button
        variant="brand"
        label={button}
        onPress={onPress}
        icon={<ArrowRight size={18} color={t.color.white} />}
        iconPosition="right"
      />
    </HeroShell>
  );
}
