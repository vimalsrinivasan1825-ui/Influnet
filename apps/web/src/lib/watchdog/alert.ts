import { logger } from '../logger';

/** Critical rings a phone if one is set up; warning only writes. */
export type Severity = 'critical' | 'warning';

export interface Alert {
  name: string;
  severity: Severity;
  /** What happened, in plain words, for whoever is woken by it. */
  text: string;
  /** Counts only: these lines leave the app, so no names, phones or emails. */
  counts?: Record<string, number>;
}

/**
 * Azure turns this line into an email, Teams post or call. The message text is
 * matched exactly by scripts/setup-azure-alerts.sh, so change both or neither.
 */
export function raiseAlert(alert: Alert): void {
  const { name, severity, text, counts } = alert;
  logger.warn('[alert]', { name, severity, text, ...counts });
}
