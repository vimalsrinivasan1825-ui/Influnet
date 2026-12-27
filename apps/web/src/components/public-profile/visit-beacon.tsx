'use client';

/**
 * Tells the server that this profile was opened (lib/profile-visits.ts).
 *
 * Runs only in a real browser after the page loads, so crawlers and link
 * previews that never run scripts are not counted. Sent on every load: the
 * server keeps one visitor per day and adds up how often they opened it.
 */
import { useEffect } from 'react';

const VISITOR_KEY = 'influnet.visitor';

const newId = () => (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').padEnd(16, '0');

function visitorId(): string {
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = newId();
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    // Storage blocked (private mode, some in-app browsers). Better counted as a
    // new person each time than not counted at all.
    return newId();
  }
}

export function ProfileVisitBeacon({ username }: { username: string }) {
  useEffect(() => {
    const url = `/api/creators/${encodeURIComponent(username)}/visit`;
    const payload = JSON.stringify({ visitor: visitorId(), ref: document.referrer.slice(0, 500) });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([payload], { type: 'application/json' }));
        return;
      }
      void fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        keepalive: true,
        credentials: 'same-origin',
      }).catch(() => {});
    } catch {
      /* A counter is never a reason for the page to fail. */
    }
  }, [username]);

  return null;
}
