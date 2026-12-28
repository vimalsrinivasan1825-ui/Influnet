/**
 * Who is interrupted by an app update.
 *
 * The live app (channel "production"): nobody. The update downloads quietly and
 * is used the next time the app is opened. Every other build keeps the card in
 * the middle of the screen, so testers are never on old code without knowing.
 *
 * The one exception in the live app: `extra.importantUpdateFrom` in app.json, a
 * time like LAST_COMMIT_TIME. Phones running code older than it get a slim
 * "Update ready" bar above the tab bar once the update is downloaded. A time
 * rather than a yes/no, so later updates still tell the phones that missed it.
 *
 * No imports, so the rules can be tested without a phone.
 */
export const quietUpdates = (channel: string | null | undefined) => channel === 'production';

/** `manifest` is the NEW update's, `running` is this code's LAST_COMMIT_TIME. */
export function isImportantUpdate(manifest: unknown, running: string): boolean {
  const from = (manifest as { extra?: { expoClient?: { extra?: { importantUpdateFrom?: unknown } } } } | null | undefined)
    ?.extra?.expoClient?.extra?.importantUpdateFrom;
  if (typeof from !== 'string' || !from) return false;
  const wanted = Date.parse(from);
  const have = Date.parse(running);
  return Number.isFinite(wanted) && Number.isFinite(have) && have < wanted;
}
