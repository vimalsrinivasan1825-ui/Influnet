/**
 * The first collab, with Influnet itself: the request, then whichever step they
 * are on. One screen, so a reminder always opens the right thing.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { MessageCircle } from 'lucide-react-native';
import { collabHelpOpen, dayLabel, followersShort, indiaDay, reelIdea, rewardLength } from '@influnet/core';
import { noteCollabOpen, useFirstCollab } from '@/lib/first-collab';
import { maybeAskForPush } from '@/lib/push-prompt';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { collabArt } from '@/components/first-collab/card';
import { CollabSteps, LaterSheet, WhiteCard } from '@/components/first-collab/parts';
import { PlanStep } from '@/components/first-collab/plan-step';
import { LinkStep, Musts, ViewsStep } from '@/components/first-collab/reel-steps';
import { DetailScreen, FactTiles, RoundButton } from '@/components/detail-screen';
import { Appear, Button, ErrorState, SkeletonCard, StickyFooter, Txt, type SheetRef } from '@/components/ui';

export default function FirstCollabScreen() {
  const t = useTheme();
  const router = useRouter();
  const { state, error, loading, refreshing, refresh, step, busy, problem } = useFirstCollab();
  const later = useRef<SheetRef>(null);
  const [replan, setReplan] = useState(false);
  const c = state?.collab ?? null;
  const status = c?.status;

  useEffect(() => {
    if (!status) return;
    noteCollabOpen(status);
    void maybeAskForPush('request_received');
  }, [status]);

  const chat = () => router.push('/first-collab/chat');
  const accept = async () => {
    if (await step({ action: 'accept' })) chat();
  };

  if (!c || !state) {
    return (
      <DetailScreen art={loading ? undefined : ART.gift} refreshing={refreshing} onRefresh={refresh}>
        {loading ? <><SkeletonCard /><SkeletonCard /></> : error ? <ErrorState message={error} onRetry={refresh} /> : (
          <View style={{ gap: 12 }}>
            <Txt variant="title1" center accessibilityRole="header">Your first collab</Txt>
            <Txt variant="body" tone="soft" center>
              {!state ? 'There is no collab from Influnet for you right now.'
                : state.locked?.reason === 'verify' ? `Verify your Instagram first. With ${followersShort(state.terms.min_followers)} followers or more, Influnet sends you a request.`
                : state.locked ? `It opens when your Instagram reaches ${followersShort(state.terms.min_followers)} followers. You have ${followersShort(state.locked.followers ?? 0)} now.`
                : 'You are in. Your request is on its way, we will let you know when it is here.'}
            </Txt>
            {state?.locked?.reason === 'verify' ? <Button variant="brand" label="Verify Instagram" onPress={() => router.push('/verification')} /> : <Button variant="brand" label="Browse campaigns" onPress={() => router.push('/campaigns')} />}
          </View>
        )}
      </DetailScreen>
    );
  }

  const terms = state.terms;
  const reward = rewardLength(terms.reward_months);
  const goal = c.goal_views.toLocaleString('en-IN');
  const late = !!c.post_on && c.post_on < indiaDay();
  const head: Record<typeof c.status, [string, string]> = {
    offered: ['Influnet wants to collab with you', c.followers >= terms.min_followers ? `You have ${followersShort(c.followers)} followers. This is your first request, and it is from us.` : 'This is your first request, and it is from us.'],
    accepted: [c.attempt === 2 ? 'Your second try' : 'Plan your reel', 'Two choices and you are set.'],
    planned: [late ? 'Is your reel up?' : c.post_on === indiaDay() ? 'Today is reel day' : `You post on ${dayLabel(c.post_on)}`, reelIdea(c.idea)?.title ?? ''],
    counting: ['Your reel is counting', `Reach ${goal} views for ${reward} of Pro.`],
    won: ['You did it', `${c.views.toLocaleString('en-IN')} views. Pro is yours for ${reward}.`],
    missed: [c.attempt === 1 ? 'So close' : 'That is a wrap', `Your reel reached ${c.views.toLocaleString('en-IN')} of ${goal} views.`],
  };

  const footer = c.status === 'offered' ? (
    <StickyFooter>
      {problem ? <Txt variant="footnote" tone="danger" center>{problem}</Txt> : null}
      <Button variant="brand" label="Yes, let's do it" loading={busy === 'accept'} onPress={() => void accept()} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button variant="secondary" size="md" label="Ask first" style={{ flex: 1 }} onPress={chat} />
        <Button variant="ghost" size="md" label="Not now" style={{ flex: 1 }} onPress={() => later.current?.expand()} />
      </View>
    </StickyFooter>
  ) : undefined;

  return (
    <>
      <DetailScreen
        art={collabArt(c)}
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
              <WhiteCard>
                <Txt variant="title3">What you will do</Txt>
                <Txt variant="body" tone="soft">Post a reel of 20 seconds or more that shows Influnet. Tag @influnet and start the caption with #ad. Three ideas are ready for you.</Txt>
                <Txt variant="body" tone="soft">{terms.consolation_months ? `If you miss the goal, you still get Pro for ${rewardLength(terms.consolation_months)} and one more try.` : 'If you miss the goal, you get one more try.'}</Txt>
              </WhiteCard>
            </>
          ) : null}

          {c.status === 'accepted' || (c.status === 'planned' && replan) ? <PlanStep c={c} step={step} busy={busy === 'plan'} onDone={() => setReplan(false)} /> : null}

          {c.status === 'planned' && !replan ? (
            <>
              <LinkStep step={step} busy={busy === 'link'} />
              <Musts />
              <Button variant="secondary" label="Change my idea or day" onPress={() => setReplan(true)} />
            </>
          ) : null}

          {c.status === 'counting' ? <ViewsStep c={c} step={step} busy={busy} refresh={refresh} /> : null}

          {c.status === 'won' ? (
            <WhiteCard>
              <Txt variant="title3">{c.reward_manual ? 'We are adding your free time' : c.reward_until ? `Pro until ${dayLabel(c.reward_until)} ${c.reward_until.slice(0, 4)}` : 'Pro is on'}</Txt>
              <Txt variant="body" tone="soft">{c.reward_manual ? 'You already pay for Pro, so a person adds it to your plan by hand.' : 'Apply to as many campaigns as you like. Please keep your reel up for 30 days.'}</Txt>
              <Button variant="brand" label="Find a paid campaign" onPress={() => router.push('/campaigns')} />
              <Button variant="secondary" label="See my plan" onPress={() => router.push('/billing')} />
            </WhiteCard>
          ) : null}

          {c.status === 'missed' ? (
            <WhiteCard>
              {c.reward_until ? <Txt variant="title3">Pro is on until {dayLabel(c.reward_until)}</Txt> : null}
              <Txt variant="body" tone="soft">{c.attempt === 1 ? `You can post one more reel for ${reward} of Pro. The goal stays the same.` : 'Thank you for making it. You now know how a collab runs, and brands work the same way.'}</Txt>
              {c.attempt === 1 ? <Button variant="brand" label="Try again" loading={busy === 'retry'} onPress={() => void step({ action: 'retry' })} /> : <Button variant="brand" label="Find a paid campaign" onPress={() => router.push('/campaigns')} />}
            </WhiteCard>
          ) : null}

          <CollabSteps c={c} t={terms} />

          {c.status === 'won' || (c.status === 'missed' && c.attempt === 2) || !(state.help || collabHelpOpen(terms)) ? null : (
            <Button variant="ghost" label={state.help ? (state.help.way === 'call' ? 'Our team will call you' : 'Our team will write to you') : 'Have the team contact me'} onPress={() => router.push('/first-collab/help')} />
          )}
        </Appear>
      </DetailScreen>
      <LaterSheet sheet={later} step={step} help={collabHelpOpen(terms)} onDone={() => router.back()} />
    </>
  );
}
