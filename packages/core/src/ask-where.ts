/** What a browser answers. Written out because this package has no browser types. */
export type Whereabouts = { coords: { latitude: number; longitude: number; accuracy: number } } | { code: number };
interface Asks {
  getCurrentPosition(ok: (at: { coords: { latitude: number; longitude: number; accuracy: number } }) => void, no: (e: { code: number }) => void, options: { enableHighAccuracy: boolean; timeout: number; maximumAge: number }): void;
}

/**
 * Where this device is, asked once. Exact first; indoors that can take too long, so
 * then the rough place from Wi-Fi and the mobile network, which is enough for a pin.
 */
export async function askWhere(geo: Asks): Promise<Whereabouts> {
  const ask = (enableHighAccuracy: boolean, timeout: number, maximumAge: number) =>
    new Promise<Whereabouts>((done) => geo.getCurrentPosition(done, done, { enableHighAccuracy, timeout, maximumAge }));
  const exact = await ask(true, 12_000, 0);
  // 1 is "not allowed": asking again would not change that.
  if ('coords' in exact || exact.code === 1) return exact;
  return ask(false, 15_000, 120_000);
}
