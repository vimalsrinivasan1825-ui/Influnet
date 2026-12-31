/**
 * The first collab, with Influnet itself: the request, then whichever step they
 * are on. One screen, so a reminder always opens the right thing.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { MessageCircle } from 'lucide-react-native';
import { collabSay, dayLabel, indiaDay, reelIdeaTitle, rewardLength, type CollabTextKey } from '@influnet/core';
import { noteCollabOpen, useCollabPreview, useFirstCollab } from '@/lib/first-collab';
import { maybeAskForPush } from '@/lib/push-prompt';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { collabArt } from '@/components/first-collab/card';
import { CollabHero, CollabSteps, LaterSheet, RewardCard, WhiteCard } from '@/components/first-collab/parts';
import { PlanStep } from '@/components/first-collab/plan-step';
import { LinkStep, Musts, ViewsStep } from '@/components/first-collab/reel-steps';
import { DetailScreen, FactTiles, RoundButton } from '@/components/detail-screen';
import { Appear, Button, ErrorState, SkeletonCard, StickyFooter, Txt, type SheetRef } from '@/components/ui';

export default function FirstCollabScreen() {
  const t = useTheme();
  const router = useRouter();
  const { state, error, loading, refreshing, refresh, step, busy, problem } = useFirstCollab();
  const later = useRef<SheetRef>(null);
  const preview = useCollabPreview();
  const [replan, setReplan] = useState(false);
  const c = state?.collab ?? null;
  const status = c?.status;

  useEffect(() => {
    if (!status || preview) return;
    noteCollabOpen(status);
    void maybeAskForPush('request_received');
  }, [status, preview]);
  // The console shows the sheet as its own page.
  const showLater = preview?.screen === 'later';
  useEffect(() => {
    if (!showLater) return;
    const timer = setTimeout(() => later.current?.expand(), 400);
    return () => clearTimeout(timer);
  }, [showLater]);

  const chat = () => router.push('/first-collab/chat');
  const accept = async () => {
    if (await step({ action: 'accept' })) chat();
  };

  if (!c || !state) {
    return (
      <DetailScreen art={loading ? undefined : ART.gift} refreshing={refreshing} onRefresh={refresh}>
        {loading ? <><SkeletonCard /><SkeletonCard /></> : error ? <ErrorState message={error} onRetry={refresh} /> : (
          <View style={{ gap: 12 }}>
            <Txt variant="title1" center accessibilityRole="header">{collabSay(state?.terms, 'locked_title')}</Txt>
            <Txt variant="body" tone="soft" center>
              {!state ? 'There is no collab from Influnet for you right now.'
                : collabSay(state.terms, state.locked?.reason === 'verify' ? 'locked_verify' : state.locked ? 'locked_followers' : 'locked_wait', { followers: state.locked?.followers ?? 0 })}
            </Txt>
            {state?.locked?.reason === 'verify' ? <Button variant="brand" label="Verify Instagram" onPress={() => router.push('/verification')} /> : <Button variant="brand" label="See how Influnet works" onPress={() => router.push('/how-it-works')} />}
          </View>
        )}
      </DetailScreen>
    );
  }

  const terms = state.terms;
  const say = (key: CollabTextKey) => collabSay(terms, key, c);
  const goal = c.goal_views.toLocaleString('en-IN');
  const late = !!c.post_on && c.post_on < indiaDay();
  const head: Record<typeof c.status, [string, string]> = {
    offered: [say('offer_title'), say(c.followers >= terms.min_followers ? 'offer_sub' : 'offer_sub_picked')],
    accepted: [say(c.attempt === 2 ? 'plan_title_again' : 'plan_title'), say('plan_sub')],
    planned: [say(late ? 'post_title_late' : c.post_on === indiaDay() ? 'post_title_today' : 'post_title'), reelIdeaTitle(c.idea, terms) ?? ''],
    counting: [say('count_title'), say('count_sub')],
    won: [say('won_title'), say('won_sub')],
    missed: [say(c.attempt === 1 ? 'missed_title' : 'missed_title_last'), say('missed_sub')],
  };

  const footer = c.status === 'offered' ? (
    <StickyFooter>
      {problem ? <Txt variant="footnote" tone="danger" center>{problem}</Txt> : null}
      <Button variant="brand" label={say('offer_yes')} loading={busy === 'accept'} onPress={() => void accept()} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button variant="secondary" size="md" label={say('offer_ask')} style={{ flex: 1 }} onPress={chat} />
        <Button variant="ghost" size="md" label={say('offer_later')} style={{ flex: 1 }} onPress={() => later.current?.expand()} />
      </View>
    </StickyFooter>
  ) : undefined;

  return (
    <>
      <DetailScreen
        hero={<CollabHero art={collabArt(c, terms)} />}
        title={head[c.status][0]}
        refreshing={refreshing}
        onRefresh={refresh}
        actions={<RoundButton label="Open the chat" onPress={chat}><MessageCircle size={20} color={t.color.content} /></RoundButton>}
        footer={footer}
      >
        <Appear key={c.status} index={0} style={{ gap: t.spacing.lg }}>
          <View style={{ gap: 6 }}>
            <Txt variant="title1" center accessibilityRole="header">{head[c.status][0]}</Txt>
            <Txt variant="body" tone="soft" center>{head[c.status][1]}</Txt>
          </View>
          {problem && c.status !== 'offered' ? <Txt variant="footnote" tone="danger" center>{problem}</Txt> : null}

          {c.status === 'offered' ? (
            <>
              <FactTiles tiles={[{ label: 'You post', value: '1 reel' }, { label: 'Views', value: goal }, { label: 'Free Pro', value: terms.reward_months === 12 ? '1 year' : `${terms.reward_months} mo` }]} />
              <RewardCard c={c} terms={terms} />
              <WhiteCard>
                <Txt variant="title3">{say('do_title')}</Txt>
                <Txt variant="body" tone="soft">{say('do_body')}</Txt>
                <Txt variant="body" tone="soft">{terms.consolation_months ? say('do_miss') : say('a_miss_none')}</Txt>
              </WhiteCard>
            </>
          ) : null}

          {c.status === 'accepted' || (c.status === 'planned' && replan) ? <PlanStep c={c} terms={terms} step={step} busy={busy === 'plan'} onDone={() => setReplan(false)} /> : null}

          {c.status === 'planned' && !replan ? (
            <>
              <LinkStep terms={terms} step={step} busy={busy === 'link'} />
              <Musts terms={terms} />
              <Button variant="secondary" label="Change my idea or day" onPress={() => setReplan(true)} />
            </>
          ) : null}

          {c.status === 'counting' ? <ViewsStep c={c} terms={terms} step={step} busy={busy} refresh={refresh} /> : null}

          {c.status === 'won' ? (
            <WhiteCard>
              <Txt variant="title3">{c.reward_manual ? 'We are adding your free time' : c.reward_until ? `Pro until ${dayLabel(c.reward_until)} ${c.reward_until.slice(0, 4)}` : 'Pro is on'}</Txt>
              <Txt variant="body" tone="soft">{c.reward_manual ? 'You already pay for Pro, so a person adds it to your plan by hand.' : say('won_body')}</Txt>
              <Button variant="brand" label={say('won_button')} onPress={() => router.push('/campaigns')} />
              <Button variant="secondary" label="See my plan" onPress={() => router.push('/billing')} />
            </WhiteCard>
          ) : null}

          {c.status === 'missed' ? (
            <WhiteCard>
              {c.reward_until ? <Txt variant="title3">Pro is on until {dayLabel(c.reward_until)}</Txt> : null}
              <Txt variant="body" tone="soft">{say(c.attempt === 1 ? 'missed_body' : 'missed_body_last')}</Txt>
              {c.attempt === 1 ? <Button variant="brand" label={say('missed_button')} loading={busy === 'retry'} onPress={() => void step({ action: 'retry' })} /> : <Button variant="brand" label="See campaigns" onPress={() => router.push('/campaigns')} />}
            </WhiteCard>
          ) : null}

          {['accepted', 'planned', 'counting'].includes(c.status) ? <RewardCard c={c} terms={terms} /> : null}
          <CollabSteps c={c} t={terms} />

          {/* Asked before 2026-12-31, when the app offered it: the promise still holds. */}
          {state.help ? <Txt variant="footnote" tone="muted" center>{state.help.way === 'call' ? 'You asked for a call. Our team will call you.' : 'You asked for a message. Our team will write to you in Support.'}</Txt> : null}
          <View style={{ alignItems: 'center', gap: 2 }}>
            <Txt variant="footnote" tone="muted" center>{say('help_line')}</Txt>
            <Button variant="ghost" size="md" label="Get help" onPress={() => router.push('/support')} />
          </View>
        </Appear>
      </DetailScreen>
      <LaterSheet sheet={later} terms={terms} step={step} onDone={() => router.back()} />
    </>
  );
}
