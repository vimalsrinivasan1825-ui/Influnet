import { apiFetch } from '@/lib/api-client';

type StreamToken = { token: string; name?: string };
let pending: { userId: string; req: ReturnType<typeof apiFetch<StreamToken>> } | null = null;

/**
 * The chat token for the signed-in user. The dashboard shell and the Messages
 * page both connect on load; while one request is out, the other shares it.
 */
export function fetchStreamToken(userId: string) {
  if (pending?.userId === userId) return pending.req;
  const mine = { userId, req: apiFetch<StreamToken>('/api/stream/token', { method: 'POST' }) };
  pending = mine;
  const done = () => {
    if (pending === mine) pending = null;
  };
  mine.req.then(done, done);
  return mine.req;
}
