/**
 * Fills the broadcast form from a saved broadcast. A draft is edited in place;
 * anything already sent is copied, because its results belong to that send and
 * the app never shows someone a card they have already closed.
 */
import { shownPictures } from '@/lib/broadcast-pictures';

type Audience = Record<string, unknown>;

/** Key order and empty lists do not matter: the database returns its own order. */
const canon = (a: Audience) =>
  JSON.stringify(Object.keys(a).sort().map((k) => [k, Array.isArray(a[k]) ? [...(a[k] as unknown[])].sort() : a[k]]));

export const sameAudience = (a: Audience, b: Audience) => canon(a) === canon(b);

/** The one person it was for, if it was for one person. */
export function onlyPerson(audience: Audience | null | undefined): string | null {
  const ids = audience?.user_ids;
  return Array.isArray(ids) && ids.length === 1 ? String(ids[0]) : null;
}

export function formFromBroadcast(b: Record<string, any>, presets: { key: string; audience: Audience }[]) {
  const draft = b.status === 'draft';
  const audience: Audience = b.audience ?? {};
  return {
    name: b.name ?? '',
    kind: b.kind,
    title: b.title ?? '',
    body: b.body ?? '',
    icon_url: b.icon_url ?? '',
    image_url: b.image_url ?? '',
    in_app_image_url: b.in_app_image_url ?? '',
    show_icon: b.show_icon !== false,
    show_banner: b.show_banner !== false,
    show_in_app_image: b.show_in_app_image !== false,
    deep_link: b.deep_link ?? '',
    cta_label: b.cta_label ?? '',
    channels: (b.channels ?? []) as string[],
    in_app_style: shownPictures(b).inApp ? 'modal' : b.in_app_style ?? 'modal',
    preset: onlyPerson(audience)
      ? 'person'
      : presets.find((p) => p.key !== 'person' && sameAudience(p.audience, audience))?.key ?? 'same',
    grouped: b.group_size != null,
    group_size: b.group_size ?? 50,
    group_minutes: b.group_minutes ?? 30,
    // A copy goes back to waiting for the morning.
    at_night: draft && b.respect_quiet_hours === false,
    // A copy goes out once: copying the repeat as well would leave two running.
    frequency: draft ? b.frequency ?? 'once' : 'once',
    send_at: draft && b.send_at && new Date(b.send_at) > new Date() ? localInput(new Date(b.send_at)) : '',
    time_ist: String(b.time_ist ?? '10:00').slice(0, 5),
    by_weekday: (b.by_weekday?.length ? b.by_weekday : [1]) as number[],
    by_monthday: b.by_monthday ?? 1,
  };
}

/** What a datetime-local box takes: this computer's own time, to the minute. */
function localInput(d: Date) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
