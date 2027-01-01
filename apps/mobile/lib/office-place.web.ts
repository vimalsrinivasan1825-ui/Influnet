/** The browser can ask where it is, so the place is saved without leaving the page. */
import { endpoints } from './api';

/** Resolves to what went wrong, or null. */
export async function shareOfficePlace(): Promise<string | null> {
  if (!navigator.geolocation) return 'This browser cannot share a location. Paste a maps link instead.';
  const at = await new Promise<GeolocationPosition | GeolocationPositionError>((resolve) =>
    navigator.geolocation.getCurrentPosition(resolve, resolve, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 }));
  if (!('coords' in at)) return at.code === 1 ? 'You did not allow the location. You can paste a maps link instead.' : 'We could not find where you are. Try again, or paste a maps link.';
  const { latitude, longitude, accuracy } = at.coords;
  const res = await endpoints.businessCheck({ action: 'place', latitude, longitude, accuracy });
  return res.ok ? null : res.error || 'Could not save the location.';
}
