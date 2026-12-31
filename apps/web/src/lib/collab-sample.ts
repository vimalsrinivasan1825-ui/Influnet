/** Made-up creators for the preview in Admin > First collab > Screens. Nobody's real data. */
import {
  COLLAB_QUESTIONS, indiaDay, type CollabCopy, type CollabScreenKey, type FirstCollab, type FirstCollabState, type FirstCollabTerms,
} from '@influnet/core';

/** The same screen in its different situations. The first is shown first. */
export const COLLAB_SITUATIONS: Partial<Record<CollabScreenKey, { key: string; label: string }[]>> = {
  request: [{ key: 'followers', label: 'Enough followers' }, { key: 'picked', label: 'Picked by us' }],
  plan: [{ key: 'first', label: 'First try' }, { key: 'again', label: 'Second try' }],
  post: [{ key: 'today', label: 'Reel day' }, { key: 'before', label: 'Before' }, { key: 'late', label: 'After' }],
  count: [{ key: 'open', label: 'Counting' }, { key: 'checking', label: 'We are checking' }],
  missed: [{ key: 'first', label: 'First try' }, { key: 'again', label: 'Second try' }],
  locked: [{ key: 'followers', label: 'Too few followers' }, { key: 'verify', label: 'Not verified' }, { key: 'wait', label: 'On its way' }],
};

export function sampleState(screen: CollabScreenKey, situation: string, terms: FirstCollabTerms, copy: CollabCopy): FirstCollabState {
  const at = new Date().toISOString();
  const base: FirstCollab = {
    status: 'offered', attempt: 1, followers: Math.max(14_200, terms.min_followers), goal_views: 5000, offered_at: at, seen_at: at, accepted_at: null, post_by: null, idea: null, post_on: null,
    reel_url: null, reel_checks: null, posted_at: null, count_until: null, views: 0, proof_status: null, proof_views: null, proof_note: null, reward_until: null, reward_manual: false,
  };
  const again = situation === 'again' ? 2 : 1;
  const reel: Partial<FirstCollab> = {
    idea: 'profile', post_on: indiaDay(-4), reel_url: 'https://www.instagram.com/reel/example/', posted_at: at, count_until: new Date(Date.now() + 9.5 * 86_400_000).toISOString(),
    reel_checks: [{ key: 'account', ok: true }, { key: 'date', ok: true }, { key: 'tag', ok: true }, { key: 'ad', ok: true }],
  };
  const looks: Record<CollabScreenKey, Partial<FirstCollab> | null> = {
    request: situation === 'picked' ? { followers: Math.max(0, Math.round(terms.min_followers / 3)) } : {},
    later: {}, card: {}, locked: null,
    plan: { status: 'accepted', attempt: again },
    post: { status: 'planned', idea: 'profile', post_on: indiaDay(situation === 'before' ? 3 : situation === 'late' ? -2 : 0) },
    count: { status: 'counting', views: 3180, ...reel, ...(situation === 'checking' ? { proof_status: 'pending', proof_views: 4200 } : {}) },
    won: { status: 'won', views: 5240, ...reel, reward_until: new Date(Date.now() + terms.reward_months * 30.4 * 86_400_000).toISOString() },
    missed: { status: 'missed', attempt: again, views: 3180, ...reel },
    chat: { status: 'won', views: 5240, ...reel, post_on: indiaDay() },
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
      ? [{ kind: 'later', detail: 'busy' }, { kind: 'accept', detail: null }, { kind: 'plan', detail: `profile ${indiaDay()}` }, { kind: 'link', detail: null }, { kind: 'views', detail: '5240' }, { kind: 'result', detail: 'won' }]
      : screen === 'answers' ? COLLAB_QUESTIONS.map((q) => ({ kind: 'question', detail: q.key })) : [],
    help: null,
    handle: 'maya.creates',
  };
}
