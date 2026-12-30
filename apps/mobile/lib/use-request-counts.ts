/**
 * The figures on Home's requests card.
 *
 * The server sends all of them from migration 226 on. An older one sends only
 * received and accepted, so the rest are counted from the request list. That list
 * does not say what was opened: every request with no answer counts as unread.
 */
import { useEffect, useState } from 'react';
import { endpoints } from '@/lib/api';

export interface RequestCounts {
  received: number;
  accepted: number;
  /** No answer yet, read or not. */
  waiting?: number | null;
  on_hold?: number | null;
  not_opened?: number | null;
  declined?: number | null;
}

type Row = { to_user_id: string; status: string };

export function useRequestCounts(funnel: RequestCounts | null | undefined, me: string | undefined): RequestCounts | null {
  const [counted, setCounted] = useState<Partial<RequestCounts>>({});
  const old = !!funnel && !!me && funnel.on_hold == null;
  useEffect(() => {
    if (!old) return;
    if (!funnel.received) return setCounted({ on_hold: 0, not_opened: 0, declined: 0, waiting: 0 });
    let live = true;
    void endpoints.listCollabs<{ collabs: Row[] }>(500).then((res) => {
      if (!live || !res.ok) return;
      const mine = (res.data?.collabs ?? []).filter((c) => c.to_user_id === me);
      const count = (status: string) => mine.filter((c) => c.status === status).length;
      setCounted({ on_hold: count('on_hold'), not_opened: count('pending'), declined: count('declined'), waiting: count('pending') });
    });
    return () => { live = false; };
  }, [old, funnel, me]);
  if (!funnel) return null;
  return old ? { ...funnel, ...counted } : funnel;
}
