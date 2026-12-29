/**
 * The screens a broadcast can open, by name. The composer offers these instead
 * of a typed path, because a mistyped one sends everybody nowhere. Each must
 * exist on the website and in the app: tests/unit/broadcast-groups.test.ts checks.
 */
export const BROADCAST_LINKS = [
  { path: '/dashboard/profile', label: 'Their profile', button: 'Complete my profile' },
  { path: '/dashboard/settings?add=work', label: 'Add past work (creators)', button: 'Add my work' },
  { path: '/dashboard/verification', label: 'Verify Instagram (creators)', button: 'Verify now' },
  { path: '/dashboard/settings?show=bio', label: 'Copy their page link for their bio (creators)', button: 'Copy my link' },
  { path: '/dashboard/first-collab', label: 'First collab (creators)', button: 'Take a look' },
  { path: '/dashboard/campaigns', label: 'Campaigns', button: 'See campaigns' },
  { path: '/dashboard/requests', label: 'Requests', button: 'See requests' },
  { path: '/dashboard/messages', label: 'Messages', button: 'Open messages' },
  { path: '/dashboard/billing', label: 'Plan and billing', button: 'See plans' },
  { path: '/dashboard', label: 'Home', button: 'Open Influnet' },
] as const;
