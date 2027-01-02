/**
 * Translates a notification's `link` into a route this app actually has.
 *
 * Notifications are written by the web app for the web app: notify.ts stores
 * paths like `/dashboard/projects/12` and `/dashboard/messages?conv=<uuid>`.
 * Mobile has no /dashboard segment and names two of those screens differently,
 * so pushing the stored value straight into the router lands on the "unmatched
 * route" screen. The rows are shared, so the mapping has to live on this side.
 *
 * Unknown shapes return null on purpose: a row that isn't tappable is a much
 * smaller failure than one that navigates into a dead end.
 */
import type { Href } from 'expo-router';

export function toMobileHref(link: string | null | undefined): Href | null {
  if (!link) return null;

  // Only in-app dashboard paths are translatable. Anything absolute is somebody
  // else's URL and has no business being pushed onto this stack.
  if (!link.startsWith('/')) return null;

  const [rawPath, rawQuery] = link.split('?');
  const query = new URLSearchParams(rawQuery ?? '');
  const path = rawPath.replace(/\/+$/, '');

  const segments = path.split('/').filter(Boolean);
  if (segments[0] !== 'dashboard') return null;

  const [, section, id] = segments;

  switch (section) {
    // `/dashboard` alone is the home dashboard.
    case undefined:
      return '/home';

    case 'projects':
      // Work for a brand that is not on Influnet. Only a card in this app links here.
      if (id === 'outside') return '/personal-project';
      return id ? { pathname: '/projects/[id]', params: { id } } : '/projects';

    case 'messages': {
      // The web passes the conversation as ?conv=; mobile routes on the path.
      const conversationId = query.get('conv') ?? id;
      return conversationId
        ? { pathname: '/conversations/[id]', params: { id: conversationId } }
        : '/messages';
    }

    case 'requests': {
      if (id === 'new') return query.get('to') ? { pathname: '/requests/new', params: { to: query.get('to')!, name: query.get('name') ?? '' } } : '/search';
      // The web has no single-request page, so links name the request as
      // ?id= on the list path; here it opens that exact request.
      const requestId = id ?? query.get('id');
      return requestId ? { pathname: '/requests/[id]', params: { id: requestId } } : '/requests';
    }

    case 'campaigns':
      if (id === 'new') return '/campaigns/new';
      return id ? { pathname: '/campaigns/[id]', params: { id } } : '/campaigns';

    case 'first-collab':
      return '/first-collab';
    case 'support':
      return id ? { pathname: '/support/[id]', params: { id } } : '/support';
    case 'find-creator':
      return '/search';
    case 'profile-viewers':
      return '/profile-viewers';
    case 'billing':
      return '/billing';
    case 'home':
      return '/home';

    case 'activity':
      return '/activity';
    case 'connections':
      return '/connections';
    case 'settings':
      // "Add my work": the web keeps that form in settings, the app has its own screen.
      if (query.get('add') === 'work') return '/portfolio/add';
      // One thing left from the short signup (migration 245).
      if (query.get('setup')) return { pathname: '/setup/[item]', params: { item: query.get('setup')! } };
      // The bio-line reminder: the text to copy is on the verification screen here.
      return query.get('show') === 'bio' ? '/verification' : '/settings';
    case 'verification':
      return '/verification';
    // What a brand sends to be checked. Also in notifications of type 'verification'.
    case 'business-check':
      return '/business-verification';
    case 'notifications':
      return '/notifications';
    case 'profile':
      // `/dashboard/profile/design` → the public-profile design editor.
      if (id === 'designs' && query.get('design')) return { pathname: '/page-designs/[id]', params: { id: query.get('design')! } };
      return id === 'designs' ? '/page-designs' : id === 'design' ? '/profile-design' : '/profile';
    case 'links':
      return '/links';
    case 'ask':
      return '/ask';

    default:
      return null;
  }
}

/**
 * Where tapping a notification should land — the exact screen, not the area.
 *
 * Mostly `toMobileHref(link)`, but a few rows carry a link that is right for
 * the web and wrong here. The verification decisions written by SQL
 * (migrations 055/086) link to /dashboard/settings, where the web shows the
 * verification panel; on mobile that is a separate screen, and landing on
 * Settings made people hunt for it. The type says what the row is about, so
 * it wins over the link for those, except for a business check (migration 301),
 * which is about the company and has its own screen.
 */
export function notificationHref(n: { type?: string | null; link?: string | null }): Href | null {
  switch (n.type) {
    case 'verification':
      return n.link === '/dashboard/business-check' ? toMobileHref(n.link) : '/verification';
    case 'profile_view':
      return '/profile-viewers';
    default:
      return toMobileHref(n.link);
  }
}
