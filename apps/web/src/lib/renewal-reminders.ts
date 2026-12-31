/**
 * Copy for Pro renewal reminders. `stage` is 7, 3 or 1 (days or fewer to go) or
 * 0 (just ended); `daysLeft` is the real number of days, counted in India, so a
 * run that comes late does not promise more time than there is.
 */
export function renewalCopy(stage: number, periodEnd: string, daysLeft: number): { title: string; body: string } {
  if (stage === 0) {
    return {
      title: 'Your Pro plan has ended',
      body: 'Renew now to keep your Pro limits, badge and insights.',
    };
  }
  const date = new Date(periodEnd).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata',
  });
  const when = daysLeft <= 0 ? 'today' : daysLeft === 1 ? 'tomorrow' : `in ${daysLeft} days`;
  return {
    title: `Your Pro plan ends ${when}`,
    body: `Pro is active until ${date}. Renew to keep your Pro limits and badge without a gap.`,
  };
}
