'use client';

/**
 * Tells the server that this profile was opened (lib/profile-visits.ts).
 *
 * Runs only in a real browser after the page loads, so crawlers and link
 * previews that never run scripts are not counted. Every load is a view, and so
 * is coming back with the browser's back button, which loads nothing.
 *
 * influnet.io only shows this page; the login belongs to the app's host. Both
 * are one site to the browser, so asking the app directly carries the login and
 * a signed-in visitor is recorded by name instead of as a stranger.
 */
import { useEffect } from 'react';
import { LIVE_APP_HOST, PROFILE_SITE_ORIGIN } from '@influnet/core';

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
  // The "open the app" strip reads whose page this is, so the app opens on them.
  useEffect(() => {
    document.documentElement.dataset.creator = username;
    return () => { delete document.documentElement.dataset.creator; };
  }, [username]);

  useEffect(() => {
    const onSite = window.location.origin.replace('://www.', '://') === PROFILE_SITE_ORIGIN;
    const url = `${onSite ? `https://${LIVE_APP_HOST}` : ''}/api/creators/${encodeURIComponent(username)}/visit`;
    const send = () => {
      try {
        const payload = JSON.stringify({ visitor: visitorId(), ref: document.referrer.slice(0, 500) });
        // Plain text: JSON would make the browser ask permission first when the
        // page and the app are on different hosts. The server parses it as JSON.
        if (navigator.sendBeacon?.(url, new Blob([payload], { type: 'text/plain' }))) return;
        void fetch(url, { method: 'POST', body: payload, mode: 'no-cors', keepalive: true, credentials: 'include' }).catch(() => {});
      } catch {
        /* A counter is never a reason for the page to fail. */
      }
    };
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) send();
    };
    send();
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [username]);

  return null;
}
