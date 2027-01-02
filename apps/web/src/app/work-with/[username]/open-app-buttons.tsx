'use client';

import { useEffect, useState } from 'react';
import { APP_STORE_URL } from '@influnet/core';
import { isAndroid, openOrInstall } from '@/lib/open-app';

const main = 'flex h-12 w-full items-center justify-center rounded-full bg-brand font-semibold text-white hover:opacity-95';
const second = 'flex h-12 w-full items-center justify-center rounded-full border border-hairline font-semibold text-content hover:bg-surface-muted';

/** Google Play carries the creator's name into the app. The App Store cannot, so the link is copied. */
export function OpenAppButtons({ username, link }: { username: string; link: string }) {
  const [android, setAndroid] = useState<boolean | null>(null);
  useEffect(() => setAndroid(isAndroid()), []);

  async function install() {
    // Blocked in some browsers inside other apps. The app asks who it was either way.
    await navigator.clipboard?.writeText(link).catch(() => {});
    window.location.href = APP_STORE_URL;
  }

  if (android === null) return <div className="h-12" />;
  if (android) return <button type="button" className={main} onClick={() => openOrInstall(username)}>Open in the app</button>;
  return (
    <>
      <button type="button" className={main} onClick={() => void install()}>Get the app</button>
      <button type="button" className={second} onClick={() => openOrInstall(username)}>I have the app</button>
      <p className="text-center text-xs text-content-muted">We copy this creator&apos;s link for you. Paste it when the app asks who brought you.</p>
    </>
  );
}
