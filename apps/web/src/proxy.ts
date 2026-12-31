import { createServerClient } from '@supabase/ssr';
import { NextRequest, NextResponse } from 'next/server';
import { movedProfileRedirect } from '@/lib/moved-profiles';
import { safeNextPath } from '@/lib/safe-next';
import { profileSiteRedirect } from '@/lib/profile-redirect';
import { vendorEnabled } from '@/lib/feature-flags';
import { PHONE_APP, VIEW_COOKIE, asView, isAppFile, phoneAppRedirect } from '@/lib/phone-app';
import { isConsoleOwner } from '@/lib/admin-owner';
import { sectionForPage } from '@/lib/admin-access';
import { serviceRoleClient } from '@/lib/service-client';
import { countRequest, requestKind } from '@/lib/traffic-log';
import { SIGNED_OUT_PREFIX, signedOutProfilePath } from '@/lib/public-profile/signed-out-route';

// Next.js 16: the `middleware` file convention was renamed to `proxy`,
// and the file must sit at the same level as `app` (inside src/). There must
// be exactly one of the two — shipping a `middleware.ts` alongside this file
// makes every route 404.

/**
 * Correlation id for a request.
 *
 * Reused from the inbound header when a proxy already set one (Azure Container
 * Apps does), so our id matches what the platform logged; otherwise minted.
 *
 * The inbound value is attacker-controlled on a public endpoint and ends up in
 * JSON log lines, so it is accepted only if it is id-shaped and short — that
 * stops a crafted header injecting newlines and forging log entries.
 */
function resolveRequestId(request: NextRequest): string {
  const incoming = request.headers.get('x-request-id');
  return incoming && /^[A-Za-z0-9._-]{1,64}$/.test(incoming) ? incoming : crypto.randomUUID();
}

export async function proxy(request: NextRequest) {
  const requestId = resolveRequestId(request);
  const kind = requestKind(request.nextUrl.pathname, request.headers.get('x-influnet-client'));
  if (kind) countRequest(kind);

  // Every handler and server component should see the id, so thread it onto
  // the forwarded request headers rather than only onto the response.
  const headers = new Headers(request.headers);
  headers.set('x-request-id', requestId);

  // API routes take the cheap path. The session refresh below costs a Supabase
  // round trip, and paying that on every /api/* call — which already
  // authenticates itself from its own Bearer token — would add latency to
  // every request in the app for no benefit.
  if (request.nextUrl.pathname.startsWith('/api/')) {
    const res = NextResponse.next({ request: { headers } });
    res.headers.set('x-request-id', requestId);
    return res;
  }

  // Profiles of accounts moved to another environment (see lib/moved-profiles).
  // Before the session refresh: a forwarded visitor needs no Supabase round trip.
  const moved = movedProfileRedirect(new URL(request.url), {
    usernames: process.env.MOVED_PROFILE_REDIRECTS,
    target: process.env.MOVED_PROFILE_TARGET,
  }, request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
  if (moved) {
    const res = NextResponse.redirect(moved, 308);
    res.headers.set('x-request-id', requestId);
    return res;
  }

  // Old staging profile links move to influnet.io (see lib/profile-redirect).
  const shared = profileSiteRedirect({
    url: new URL(request.url),
    method: request.method,
    host: request.headers.get('x-forwarded-host') ?? request.headers.get('host'),
    cookieNames: request.cookies.getAll().map((c) => c.name),
    isRsc: request.headers.has('rsc'),
  });
  if (shared) {
    const res = NextResponse.redirect(shared, 307);
    res.headers.set('x-request-id', requestId);
    return res;
  }

  // Phones get the mobile app itself, at /m (see lib/phone-app).
  const cookieNames = request.cookies.getAll().map((c) => c.name);
  const chosenView = asView(request.nextUrl.searchParams.get('view'));
  // Two ways off: the container's variable, and the admin switch (no deploy, ~45s).
  const phoneSite = vendorEnabled('phone_website');
  const toApp = phoneAppRedirect({
    on: process.env.WEB_PHONE_APP === '1' && phoneSite,
    url: new URL(request.url),
    method: request.method,
    userAgent: request.headers.get('user-agent'),
    view: request.cookies.get(VIEW_COOKIE)?.value,
    isRsc: request.headers.has('rsc'),
    signedIn: cookieNames.some((n) => /^sb-.+-auth-token(\.\d+)?$/.test(n)),
  });
  const inPhoneApp = request.nextUrl.pathname === PHONE_APP || request.nextUrl.pathname.startsWith(`${PHONE_APP}/`);
  if (inPhoneApp && !phoneSite && !isAppFile(request.nextUrl.pathname)) {
    // Switched off: someone already in it goes to the website's own pages.
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    const res = NextResponse.redirect(url, 307);
    res.headers.set('cache-control', 'private, no-store');
    res.headers.set('x-request-id', requestId);
    return res;
  }
  if (toApp || inPhoneApp) {
    // The app reads and refreshes the session itself, so there is none to do here.
    const target = toApp ? new URL(toApp, 'http://placeholder') : null;
    const url = request.nextUrl.clone();
    if (target) {
      url.pathname = target.pathname;
      url.search = target.search;
    }
    const res = target ? NextResponse.redirect(url, 307) : NextResponse.next({ request: { headers } });
    // The same address answers differently on a phone and a computer.
    if (target) res.headers.set('cache-control', 'private, no-store');
    if (chosenView) res.cookies.set(VIEW_COOKIE, chosenView, { path: '/', sameSite: 'lax' });
    res.headers.set('x-request-id', requestId);
    return res;
  }

  // The prerendered copy has no address of its own.
  if (request.nextUrl.pathname.startsWith(`${SIGNED_OUT_PREFIX}/`)) {
    const url = request.nextUrl.clone();
    url.pathname = url.pathname.slice(SIGNED_OUT_PREFIX.length);
    return NextResponse.redirect(url, 308);
  }

  // A signed-out visitor to /<username> gets the prerendered page. No session
  // refresh either: there is no session.
  const prerendered = signedOutProfilePath({
    url: new URL(request.url),
    method: request.method,
    cookieNames: request.cookies.getAll().map((c) => c.name),
    isRsc: request.headers.has('rsc'),
  });
  if (prerendered) {
    const url = request.nextUrl.clone();
    url.pathname = prerendered;
    url.search = '';
    const res = NextResponse.rewrite(url, { request: { headers } });
    res.headers.set('x-request-id', requestId);
    // The same address shows a different page once you sign in, so nothing
    // between us and the browser may keep a copy.
    res.headers.set('cache-control', 'private, no-cache');
    return res;
  }

  const res = await updateSession(request, headers);
  if (chosenView) res.cookies.set(VIEW_COOKIE, chosenView, { path: '/', sameSite: 'lax' });
  res.headers.set('x-request-id', requestId);
  return res;
}

async function updateSession(request: NextRequest, headers: Headers) {
  let supabaseResponse = NextResponse.next({ request: { headers } });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request: { headers } });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;

  // Only /dashboard/* actually requires a session at the middleware layer —
  // every other real route (/, /login, /signup/*, /<username>, /vf/*,
  // /reset-password, /influnet, /ui-preview) is either public or does its own
  // server-side auth check (the business branch of /[username] redirects to
  // login itself when it needs to). Note that public profiles now sit at the
  // ROOT, so an unmatched path is a username lookup before it is a 404 — which
  // is exactly why nothing here may assume unknown paths are protected. This
  // used to gate on an explicit public-path allowlist and
  // send EVERYTHING else to /login, which meant a typo'd or nonexistent URL
  // (anonymous or not) was indistinguishable from a real protected page —
  // masking genuine 404s as a login prompt. Gating on the one prefix that's
  // actually protected lets an unmatched path fall through to Next's normal
  // routing, which 404s it for real.
  const requiresAuth = pathname === '/dashboard' || pathname.startsWith('/dashboard/');

  if (!user && requiresAuth) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    // Console pages carry what to open in the address. All of them alike, so the
    // answer does not tell one admin page from another.
    const keep = pathname.startsWith('/dashboard/admin/') ? url.search : '';
    if (keep) url.search = '';
    url.searchParams.set('next', pathname + keep);
    return NextResponse.redirect(url);
  }

  // A console page in no section is either the owner's or does not exist. Everyone
  // but the owner gets the same "not found" for both, from one address, so nothing
  // in the answer tells them apart.
  if (user && pathname.startsWith('/dashboard/admin/') && sectionForPage(pathname).kind === 'unknown') {
    const db = serviceRoleClient();
    if (!db || !(await isConsoleOwner(db, user.id))) {
      const url = request.nextUrl.clone();
      url.pathname = '/dashboard/admin/not-found';
      url.search = '';
      const res = NextResponse.rewrite(url, { request: { headers } });
      supabaseResponse.cookies.getAll().forEach((c) => res.cookies.set(c));
      return res;
    }
  }

  // Signed in and on /login or the /signup chooser: go where `next` asked for.
  // This used to always go to /dashboard and drop `next`, so a creator who
  // clicked "Request to collaborate" on a profile and passed through login
  // landed on the dashboard instead of the request form.
  //
  // /login?add=1 is how the account menu adds a second account while signed
  // in — the redirect was sending that straight back to the dashboard too.
  const adding = pathname === '/login' && request.nextUrl.searchParams.get('add') === '1';
  if (user && (pathname === '/login' || pathname === '/signup') && !adding) {
    const target = new URL(
      safeNextPath(request.nextUrl.searchParams.get('next')) ?? '/dashboard',
      'http://placeholder',
    );
    const url = request.nextUrl.clone();
    url.pathname = target.pathname;
    url.search = target.search;
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  // `api/` is now INCLUDED so API responses carry `x-request-id` — that header
  // is what links a tester's error screenshot to a Sentry event and a log line.
  // proxy() short-circuits for those paths before any Supabase work, so they
  // pay only a header copy.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
