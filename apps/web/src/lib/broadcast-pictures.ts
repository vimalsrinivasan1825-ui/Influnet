/**
 * The three pictures of a broadcast (migration 244), and which one people
 * really see where. The SQL that sends them follows the same rule:
 * claim_broadcast_deliveries() and get_my_announcements().
 */
export interface Pictures {
  icon_url?: string | null;
  image_url?: string | null;
  in_app_image_url?: string | null;
  show_icon?: boolean;
  show_banner?: boolean;
  show_in_app_image?: boolean;
}

export const PICTURES = [
  {
    key: 'image_url', show: 'show_banner', shape: 2, maxWidth: 1080,
    name: 'Wide picture', size: '1600 × 800',
    where: 'In the notification, when it is pulled open.',
  },
  {
    key: 'icon_url', show: 'show_icon', shape: 1, maxWidth: 512,
    name: 'Small picture', size: '512 × 512',
    where: 'At the right of a closed notification.',
  },
  {
    key: 'in_app_image_url', show: 'show_in_app_image', shape: 0.8, maxWidth: 1080,
    name: 'In-app poster', size: '1080 × 1350',
    where: 'Tall, on the card inside Influnet.',
  },
] as const;

export type PictureKind = (typeof PICTURES)[number];

/** A notification carries one picture: the wide one if it is on, else the small one. */
export function shownPictures(p: Pictures) {
  const wide = p.show_banner !== false && p.image_url ? p.image_url : null;
  const small = p.show_icon !== false && p.icon_url ? p.icon_url : null;
  return {
    push: wide ?? small,
    pushIsWide: !!wide,
    smallUnused: !!wide && !!small,
    inApp: p.show_in_app_image !== false && p.in_app_image_url ? p.in_app_image_url : null,
  };
}
