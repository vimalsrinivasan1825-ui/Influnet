/** The words of the support chat, the same in the app and on the website. */
export const SUPPORT_NAME = 'Influnet Support';
export const SUPPORT_LINE = 'Quick answers, real people';

/** What it is about, so the right person picks it up. `key` is support_tickets.category. */
export const SUPPORT_TOPICS = [
  { key: 'payment', label: 'Payment or Pro' },
  { key: 'project', label: 'A project' },
  { key: 'account', label: 'My account' },
  { key: 'verification', label: 'Verification' },
  { key: 'bug', label: 'Something is broken' },
] as const;

export interface SupportChatMessage {
  id: string;
  body: string;
  from_admin: boolean;
  created_at: string;
  /** Set on an automatic answer: which known answer it is (support-auto.ts). */
  auto_key?: string | null;
}

/** Under the chat: 'person' while someone from the team has to answer. */
export type SupportWait = 'person' | null;
export const SUPPORT_WAITING = 'Our team has your message and will answer here.';

export function supportWelcome(name?: string | null): string {
  const first = name?.trim().split(/\s+/)[0];
  return `Hi${first ? ` ${first}` : ''}, how can we help? Simple questions get an answer at once. For anything else, our team answers in this chat.`;
}
