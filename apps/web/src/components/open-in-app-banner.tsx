'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { LIVE_APP_HOST, PROFILE_SITE_ORIGIN } from '@influnet/core';
import { isAndroid, openOrInstall } from '@/lib/open-app';

/**
 * "Open in the Influnet app" at the bottom of a phone visit. Shown on every visit
 * (owner, 2027-01-02); closing it lasts until the browser tab is closed.
 *
 * On a creator's page it opens the app on that creator, so a brand does not lose who
 * it came for. iPhones go through /work-with first: the App Store carries nothing, so
 * the link has to be copied there.
 *
 * Not shown on a computer, or inside the app's own web view.
 */

const DISMISS_KEY = 'influnet:open-in-app';

function isMobileWeb(): boolean {
  if (typeof navigator === 'undefined') return false;
  // In the app's WebView — never nudge.
  if ((window as any).ReactNativeWebView) return false;
  // Opened from the app, or with app links of their own (join): the banner would cover their button.
  if (/^\/(pay|office-pin|join|work-with)\//.test(window.location.pathname)) return false;
  const ua = navigator.userAgent || '';
  return /android|iphone|ipad|ipod/i.test(ua);
}

export function OpenInAppBanner() {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Publish the banner's height while it is up, so anything else fixed to the
  // bottom of the screen (the public profile's request bar, the report button)
  // can sit above it instead of underneath.
  useEffect(() => {
    const el = ref.current;
    const rootStyle = document.documentElement.style;
    if (!show || !el) return;
    const publish = () => rootStyle.setProperty('--app-banner-h', `${el.offsetHeight}px`);
    publish();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(publish) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      rootStyle.removeProperty('--app-banner-h');
    };
  }, [show]);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = window.sessionStorage.getItem(DISMISS_KEY) !== null;
    } catch {
      /* private mode — treat as not dismissed, it just won't persist */
    }
    if (!dismissed && isMobileWeb()) setShow(true);
  }, []);

  function remember() {
    try {
      window.sessionStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
    setShow(false);
  }

  function openApp() {
    const creator = document.documentElement.dataset.creator ?? null;
    if (creator && !isAndroid()) {
      // influnet.io only shows the page; the rest lives on the app's host.
      const onSite = window.location.origin.replace('://www.', '://') === PROFILE_SITE_ORIGIN;
      window.location.href = `${onSite ? `https://${LIVE_APP_HOST}` : ''}/work-with/${encodeURIComponent(creator)}`;
      return;
    }
    openOrInstall(creator);
  }

  if (!show) return null;

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Open in the Influnet app"
      className="fixed inset-x-0 bottom-0 z-[100] border-t border-hairline bg-surface-card px-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.25)]"
    >
      <div className="mx-auto flex max-w-md items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-lg font-black text-brand">
          I
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-content">Influnet works better in the app</p>
          <p className="text-xs text-content-muted">Faster, with notifications.</p>
        </div>
        <button
          onClick={openApp}
          className="shrink-0 rounded-lg bg-brand px-3 py-2 text-xs font-bold text-white"
        >
          Open app
        </button>
        <button
          onClick={remember}
          aria-label="Continue in browser"
          className="shrink-0 rounded-lg p-1.5 text-content-muted hover:bg-surface-muted"
        >
          <X className="size-4" />
        </button>
      </div>
      <button
        onClick={remember}
        className="mx-auto mt-1.5 block text-[0.6875rem] font-semibold text-content-muted underline"
      >
        Continue on the web
      </button>
    </div>
  );
}
