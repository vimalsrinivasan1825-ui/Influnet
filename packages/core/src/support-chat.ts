/** The words of the support chat, the same in the app and on the website. */
export const SUPPORT_NAME = 'Influnet Support';
export const SUPPORT_LINE = 'A real person from our team answers here.';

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
}

export function supportWelcome(name?: string | null): string {
  const first = name?.trim().split(/\s+/)[0];
  return `Hi${first ? ` ${first}` : ''}, how can we help? Write to us here and our team will answer in this chat.`;
}
