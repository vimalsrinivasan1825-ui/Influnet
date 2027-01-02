/**
 * A business invites a creator who is not on Influnet yet (migration 303). An invite
 * is for one Instagram name and counts when its owner proves it here, whichever way
 * they arrived. Nothing here may promise a creator work: it is one brand, asking them.
 */

/** Stars for each side, once the creator has verified that Instagram. */
export const INVITE_STARS = 10;

/** GET /api/brand-invites, POST /api/brand-invites. */
export interface BrandInvite {
  id: string;
  /** The Instagram name, without the @. */
  handle: string;
  url: string;
  created_at: string;
  joined_at: string | null;
  /** Here now, so a request can be sent. */
  creator: { user_id: string; username: string | null; name: string } | null;
}
export interface BrandInvites {
  invites: BrandInvite[];
  /** What the business has earned. */
  stars: number;
}

/** What the business sends. Their own words come first in the chat they paste it in. */
export const inviteMessage = (i: Pick<BrandInvite, 'handle' | 'url'>) =>
  `Hi @${i.handle}! I would like to work with you and run our project on Influnet, where the request, the agreement and the payment stay in one place. Joining is free. Verify this Instagram there and I can send you my request: ${i.url}`;

export const INVITE_TEXT = {
  title: (handle: string) => `@${handle} is not on Influnet yet`,
  body: `Send them your invite. When they join and verify this Instagram, we tell you and you can send your request. You both get ${INVITE_STARS} stars.`,
  button: 'Invite this creator',
  /** What was typed names nobody on Instagram. */
  noName: 'Not on Influnet yet? Search their Instagram name and you can invite them.',
  waiting: 'Invited. We will tell you when they join.',
  joined: 'Joined. Send your request.',
} as const;

/** A business that has not started. Waiting to be verified stops only campaigns. */
export const START_TEXT = {
  title: 'You can start today',
  waiting: 'No need to wait for verification. Only campaigns need it.',
  ready: 'Work with a creator you already know.',
  steps: ['Find a creator by their Instagram name', 'Send a request. Not here yet? Invite them', 'They accept, and your project starts'],
  button: 'Find a creator',
} as const;
