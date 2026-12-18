'use client';

/**
 * Tells the server, once, that this profile was opened (lib/profile-visits.ts).
 *
 * Runs only in a real browser after the page loads, so crawlers and link
 * previews that never run scripts are not counted. One beacon per profile per
 * browser tab per day: refreshing the page sends nothing more.
 */
import { useEffect } from 'react';

const VISITOR_KEY = 'influnet.visitor';

function visitorId(): string | null {
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '');
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    // Storage blocked (private mode, some in-app browsers): the server still
    // counts a signed-in visitor from the session cookie.
    return null;
  }
}

export function ProfileVisitBeacon({ username }: { username: string }) {
  useEffect(() => {
    const day = new Date().toISOString().slice(0, 10);
    const sentKey = `influnet.visit:${username.toLowerCase()}:${day}`;
    try {
      if (window.sessionStorage.getItem(sentKey)) return;
      window.sessionStorage.setItem(sentKey, '1');
    } catch {
      /* fall through and send once for this render */
    }

    const url = `/api/creators/${encodeURIComponent(username)}/visit`;
    const payload = JSON.stringify({ visitor: visitorId() });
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
