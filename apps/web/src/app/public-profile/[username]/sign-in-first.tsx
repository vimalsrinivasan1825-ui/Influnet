'use client';

import { useEffect } from 'react';

/**
 * Sends a signed-out visitor from a private business profile to log in.
 *
 * Not `redirect()`: from a prerendered page Next writes the Location header
 * twice, and Azure's ingress joins the two with a comma into an address that
 * does not exist (seen on dev, 2026-12-23).
 */
export function SignInFirst({ username }: { username: string }) {
  const href = `/login?next=/${username}`;
  useEffect(() => {
    window.location.replace(href);
  }, [href]);
  return (
    <main className="flex min-h-[100dvh] items-center justify-center p-6 text-center">
      <p>
        This profile is private.{' '}
        <a href={href} className="font-semibold underline">
          Log in to see it
        </a>
      </p>
    </main>
  );
}
