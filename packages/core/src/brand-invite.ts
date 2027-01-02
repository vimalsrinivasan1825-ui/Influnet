/**
 * A business invites a creator who is not on Influnet yet (migration 303). An invite
 * is for one Instagram name and counts when its owner proves it here, whichever way
 * they arrived. Nothing here may promise a creator work: it is one brand, asking them.
 */
import type { BrandSource } from './brand-source';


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
  sent: 'We tell you the moment they answer. You can ask more creators while you wait.',
  yes: 'Agree the work and the price in the chat. Then start the project.',
  no: 'It happens. Ask someone else, it takes a minute.',
  button: 'Find a creator',
} as const;

export interface StartStep {
  key: 'account' | 'creator' | 'request' | 'yes';
  title: string;
  note: string;
  state: 'done' | 'now' | 'later';
}

/** A business's first steps, up to the first project. The request is the one that counts. */
export function brandStartSteps(from: Pick<BrandSource, 'creator' | 'request' | 'sent'> | null | undefined): { steps: StartStep[]; done: number; title: string; note: string | null } {
  // An older server only says it went to this creator.
  const asked = from?.request ?? (from?.sent && from.creator ? { to: from.creator.name, status: 'pending' } : null);
  const who = asked?.to ?? from?.creator?.name ?? null;
  const at = asked ? 3 : who ? 2 : 1;
  const no = asked?.status === 'declined' || asked?.status === 'cancelled';
  const yes = asked?.status === 'accepted';
  const all: Omit<StartStep, 'state'>[] = [
    { key: 'account', title: 'Create your account', note: 'Done' },
    { key: 'creator', title: 'Choose a creator', note: who ?? 'Paste their link or Instagram name' },
    { key: 'request', title: 'Send your first request', note: asked ? `Sent to ${asked.to}` : 'Say what you need. It takes a minute' },
    yes ? { key: 'yes', title: 'Start the project', note: `${asked!.to} said yes. Agree the work in the chat` }
      : no ? { key: 'yes', title: 'Ask another creator', note: 'That request is closed. Try someone else' }
        : { key: 'yes', title: 'They say yes', note: asked ? `Waiting for ${asked.to}. We will tell you` : 'Then you chat and start the project' },
  ];
  return {
    steps: all.map((s, i) => ({ ...s, state: i < at ? 'done' : i === at ? 'now' : 'later' })),
    done: at,
    /** Null before the first request: the card then says whether verification matters. */
    note: yes ? START_TEXT.yes : no ? START_TEXT.no : asked ? START_TEXT.sent : null,
    title: yes ? `${asked!.to} said yes` : no ? 'Try another creator' : asked ? 'Your first request is sent' : START_TEXT.title,
  };
}
