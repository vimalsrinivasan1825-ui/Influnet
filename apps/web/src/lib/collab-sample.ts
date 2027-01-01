/** Made-up creators for the preview in Admin > First collab > Screens. Nobody's real data. */
import {
  COLLAB_QUESTIONS, indiaDay, type CollabCopy, type CollabScreenKey, type FirstCollab, type FirstCollabState, type FirstCollabTerms,
} from '@influnet/core';

/** The same screen in its different situations. The first is shown first. */
export const COLLAB_SITUATIONS: Partial<Record<CollabScreenKey, { key: string; label: string }[]>> = {
  request: [{ key: 'followers', label: 'Enough followers' }, { key: 'picked', label: 'Picked by us' }],
  plan: [{ key: 'first', label: 'First try' }, { key: 'again', label: 'Second try' }],
  post: [{ key: 'today', label: 'Reel day' }, { key: 'before', label: 'Before' }, { key: 'late', label: 'After' }],
  count: [{ key: 'reading', label: 'Being read' }, { key: 'fix', label: 'Something to fix' }, { key: 'lost', label: 'We cannot see it' }],
  won: [{ key: 'goal', label: 'View goal open' }, { key: 'reached', label: 'Goal reached' }, { key: 'gone', label: 'Reel missing' }],
  missed: [{ key: 'first', label: 'First try' }, { key: 'again', label: 'Second try' }],
  locked: [{ key: 'followers', label: 'Too few followers' }, { key: 'verify', label: 'Not verified' }, { key: 'wait', label: 'On its way' }],
};

export function sampleState(screen: CollabScreenKey, situation: string, terms: FirstCollabTerms, copy: CollabCopy): FirstCollabState {
  const at = new Date().toISOString();
  const base: FirstCollab = {
    status: 'offered', attempt: 1, followers: Math.max(14_200, terms.min_followers), goal_views: 5000, offered_at: at, seen_at: at, accepted_at: null, post_by: null, idea: null, post_on: null,
    reel_url: null, reel_checks: null, posted_at: null, count_until: null, views: 0, proof_status: null, proof_views: null, proof_note: null, reward_until: null, reward_manual: false, reel_state: null, reel_due_at: null, goal_reached_at: null,
  };
  const again = situation === 'again' ? 2 : 1;
  const reel: Partial<FirstCollab> = {
    idea: 'profile', post_on: indiaDay(-4), reel_url: 'https://www.instagram.com/reel/example/', posted_at: at, reel_state: 'up',
    reel_checks: [{ key: 'account', ok: true }, { key: 'date', ok: true }, { key: 'tag', ok: true }, { key: 'ad', ok: true }],
  };
  const pro = new Date(Date.now() + terms.reward_months * 30.4 * 86_400_000).toISOString();
  const looks: Record<CollabScreenKey, Partial<FirstCollab> | null> = {
    request: situation === 'picked' ? { followers: Math.max(0, Math.round(terms.min_followers / 3)) } : {},
    later: {}, card: {}, locked: null,
    plan: { status: 'accepted', attempt: again },
    post: { status: 'planned', idea: 'profile', post_on: indiaDay(situation === 'before' ? 3 : situation === 'late' ? -2 : 0) },
    count: {
      status: 'counting', ...reel,
      ...(situation === 'fix' ? { reel_checks: reel.reel_checks!.map((k) => (k.key === 'ad' ? { ...k, ok: false } : k)) } : situation === 'lost' ? { reel_state: 'missing', reel_checks: null } : { reel_state: null, reel_checks: null }),
    },
    won: {
      status: 'won', views: situation === 'reached' ? 5240 : 3180, ...reel, reward_until: pro, goal_reached_at: situation === 'reached' ? at : null,
      // A date in every situation, so each text on this screen can be read while it is edited.
      reel_due_at: new Date(Date.now() + (terms.grace_days ?? 2) * 86_400_000).toISOString(), ...(situation === 'gone' ? { reel_state: 'missing' } : {}),
    },
    missed: { status: 'missed', attempt: again, views: 3180, ...reel, reel_state: 'ended' },
    chat: { status: 'won', views: 5240, ...reel, post_on: indiaDay(), reward_until: pro, goal_reached_at: at },
    answers: {},
  };
  const look = looks[screen];
  const collab = look && { ...base, ...look };
  return {
    enabled: true,
    collab,
    locked: collab || situation === 'wait' ? null : situation === 'verify' ? { reason: 'verify', followers: null } : { reason: 'followers', followers: Math.round(terms.min_followers * 0.42) },
    terms: { ...terms, copy },
    trail: screen === 'chat'
      ? [{ kind: 'later', detail: 'busy' }, { kind: 'accept', detail: null }, { kind: 'plan', detail: `profile ${indiaDay()}` }, { kind: 'link', detail: null }, { kind: 'reel', detail: 'fix' }, { kind: 'result', detail: 'won' }, { kind: 'views', detail: '5240' }, { kind: 'reel', detail: 'goal' }, { kind: 'reel', detail: 'warn' }, { kind: 'reel', detail: 'back' }, { kind: 'reel', detail: 'ended' }, { kind: 'retry', detail: null }]
      : screen === 'answers' ? COLLAB_QUESTIONS.map((q) => ({ kind: 'question', detail: q.key })) : [],
    help: null,
    handle: 'maya.creates',
  };
}
