/**
 * The website on a phone is the mobile app itself, exported for the browser
 * (scripts/build-web-app.mjs) and served at /m. This file decides who gets it
 * and which app screen a website address means. Computers keep the dashboard.
 *
 * Off unless WEB_PHONE_APP=1, which the Docker image sets once the export is in
 * it. `?view=desktop` keeps one phone on the dashboard, `?view=phone` puts it
 * back; both last for the browser session.
 */
import { safeNextPath } from './safe-next';

export const PHONE_APP = '/m';
export const VIEW_COOKIE = 'influnet_view';

/** The first collab's screens, as Admin > First collab > Screens shows them. */
export const COLLAB_PREVIEW = `${PHONE_APP}/first-collab/preview`;

export type View = 'desktop' | 'phone';
export const asView = (v: string | null | undefined): View | null => (v === 'desktop' || v === 'phone' ? v : null);

/** Phones only. A tablet has room for the dashboard. */
export function isPhone(userAgent: string | null): boolean {
  const ua = userAgent ?? '';
  return /iPhone|iPod/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua));
}

/** The app screen for a website path, or null if the app has none (admin, for one). */
export function appPath(pathname: string, params: URLSearchParams): string | null {
  const [root, section, id, more] = pathname.split('/').filter(Boolean);
  const seg = (s: string) => encodeURIComponent(s);
  const query = (names: string[]) => {
    const q = new URLSearchParams();
    for (const n of names) if (params.has(n)) q.set(n, params.get(n)!);
    return q.size ? `?${q}` : '';
  };

  if (root === 'login') {
    const next = appNext(params.get('next'));
    const q = new URLSearchParams();
    if (params.get('add') === '1') q.set('add', '1');
    if (next) q.set('next', next);
    for (const n of ['message', 'ended']) if (params.has(n)) q.set(n, params.get(n)!);
    return `/login${q.size ? `?${q}` : ''}`;
  }
  // The app's sign-up always ends on Home, so one that has to end elsewhere (an
  // invitation, say) stays on the website's.
  // Its first screen repairs a half-finished signup by itself.
  if (root === 'signup' && section === 'finish') return '/';
  if (root === 'signup' && !params.has('next')) {
    return section === 'influencer' ? '/signup/creator' : section === 'business' ? '/signup/business' : '/signup';
  }
  if (root !== 'dashboard') return null;

  switch (section) {
    case undefined:
    case 'home':
    case 'influencer':
      return '/home';
    case 'projects':
      if (!id) return '/projects';
      if (id === 'external') return more ? `/external-project?id=${seg(more)}` : '/personal-project';
      return /^\d+$/.test(id) ? `/projects/${id}` : '/projects';
    case 'messages': {
      const conv = params.get('conv');
      return conv ? `/conversations/${seg(conv)}` : '/messages';
    }
    case 'requests': {
      if (id === 'new') return params.has('to') ? `/requests/new${query(['to', 'name', 'title'])}` : '/search';
      const request = id ?? params.get('id');
      return request ? `/requests/${seg(request)}` : '/requests';
    }
    case 'campaigns':
      if (id === 'new') return `/campaigns/new${query(['id'])}`;
      return id ? `/campaigns/${seg(id)}` : '/campaigns';
    case 'settings':
      // "Add my work" in a broadcast: the app has its own screen for it.
      if (params.get('add') === 'work') return '/portfolio/add';
      // The bio-line reminder: the text to copy is on the verification screen.
      return params.get('show') === 'bio' ? '/verification' : '/settings';
    case 'profile':
      return id === 'design' ? '/profile-design' : '/profile';
    case 'find-creator':
      return '/search';
    case 'socials':
      return '/social-analytics';
    case 'support':
      return id ? `/support/${seg(id)}` : '/support';
    case 'business-check':
      return '/business-verification';
    case 'activity':
    case 'billing':
    case 'connections':
    case 'first-collab':
    case 'how-it-works':
    case 'profile-viewers':
      return `/${section}`;
    default:
      return null;
  }
}

/** Where to go after signing in on a phone. Null: the app's own Home. */
function appNext(raw: string | null): string | null {
  const next = safeNextPath(raw);
  if (!next) return null;
  const to = new URL(next, 'http://placeholder');
  return appPath(to.pathname, to.searchParams) ?? next;
}

/** The website path for an app screen: a link copied on a phone, opened on a computer. */
export function websitePath(pathname: string, params: URLSearchParams): string {
  const [section, id] = pathname.slice(PHONE_APP.length).split('/').filter(Boolean);
  const more = (names: string[]) => {
    const q = new URLSearchParams();
    for (const n of names) if (params.has(n)) q.set(n, params.get(n)!);
    return q.size ? `?${q}` : '';
  };
  switch (section) {
    case 'login':
    case 'signup':
      return `/${section}`;
    case 'legal':
      return '/legal';
    case 'forgot-password':
      return '/reset-password';
    case 'projects':
      return id && /^\d+$/.test(id) ? `/dashboard/projects/${id}` : '/dashboard/projects';
    case 'external-project':
      return params.get('id') ? `/dashboard/projects/external/${encodeURIComponent(params.get('id')!)}` : '/dashboard/projects';
    case 'conversations':
      return id ? `/dashboard/messages?conv=${id}` : '/dashboard/messages';
    case 'requests':
      if (id === 'new') return `/dashboard/requests/new${more(['to'])}`;
      return id ? `/dashboard/requests?id=${id}` : '/dashboard/requests';
    case 'campaigns':
      return id ? `/dashboard/campaigns/${id}` : '/dashboard/campaigns';
    case 'creator':
    case 'business':
      return id && id !== 'public' ? `/${id}` : '/dashboard';
    case 'search':
      return '/dashboard/find-creator';
    case 'social-analytics':
      return '/dashboard/socials';
    case 'profile-design':
      return '/dashboard/profile/design';
    case 'business-verification':
      return '/dashboard/business-check';
    case 'messages':
    case 'activity':
    case 'billing':
    case 'connections':
    case 'first-collab':
    case 'how-it-works':
    case 'profile':
    case 'profile-viewers':
    case 'settings':
    case 'support':
      return `/dashboard/${section}`;
    default:
      return '/dashboard';
  }
}

/** App screens that work with nobody signed in. */
const OPEN = new Set(['', 'welcome', 'login', 'signup', 'forgot-password', 'legal']);
export const needsSignIn = (pathname: string) => !OPEN.has(pathname.slice(PHONE_APP.length).split('/')[1] ?? '');

/** The app's own files: the bundle, pictures and fonts. */
export const isAppFile = (pathname: string) => /^\/m\/(_expo|assets)\/|^\/m\/[^/]+\.[a-z]+$/.test(pathname);

export interface PhoneRequest {
  on: boolean;
  url: URL;
  method: string;
  userAgent: string | null;
  /** The cookie's value. */
  view: string | undefined;
  isRsc: boolean;
  /** Any login cookie. The real check happens in the app and on every API call. */
  signedIn: boolean;
}

/**
 * Where to send this page load, or null to leave it alone. Always a redirect:
 * the app reads its screen from the address bar.
 */
export function phoneAppRedirect(r: PhoneRequest): string | null {
  const { pathname, searchParams } = r.url;
  // Framed by the console on a computer, with made-up data only.
  if (pathname === COLLAB_PREVIEW) return null;
  const inApp = pathname === PHONE_APP || pathname.startsWith(`${PHONE_APP}/`);
  if ((r.method !== 'GET' && r.method !== 'HEAD') || (inApp && isAppFile(pathname))) return null;

  const view = asView(searchParams.get('view')) ?? asView(r.view);
  const phone = r.on && (view ? view === 'phone' : isPhone(r.userAgent));

  if (inApp) {
    if (!phone) return websitePath(pathname, searchParams);
    if (!r.signedIn && needsSignIn(pathname)) {
      const back = new URLSearchParams(searchParams);
      back.delete('view');
      const next = pathname.slice(PHONE_APP.length) + (back.size ? `?${back}` : '');
      return `${PHONE_APP}/login?next=${encodeURIComponent(next)}`;
    }
    if (r.signedIn && pathname === `${PHONE_APP}/login` && searchParams.get('add') !== '1') {
      return PHONE_APP + (safeNextPath(searchParams.get('next')) ?? '/home');
    }
    return null;
  }
  // A page already open on the dashboard fetches its next one this way.
  if (!phone || r.isRsc) return null;
  const to = appPath(pathname, searchParams);
  if (!to) return null;
  // Signed out, the dashboard answers with its login page: go there in one step.
  if (!r.signedIn && pathname.startsWith('/dashboard')) return `${PHONE_APP}/login?next=${encodeURIComponent(to)}`;
  return PHONE_APP + to;
}
