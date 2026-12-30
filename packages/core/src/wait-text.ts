/** "in 5 hours", "in 20 minutes". For a button that opens again later. */
export function waitText(at: string, now = Date.now()): string {
  const minutes = Math.max(1, Math.ceil((Date.parse(at) - now) / 60_000));
  if (minutes < 60) return `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(minutes / 60);
  return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/** Null once it is open again, or when there was nothing to wait for. */
export function waiting(at: string | null | undefined, now = Date.now()): string | null {
  return at && Date.parse(at) > now ? waitText(at, now) : null;
}
