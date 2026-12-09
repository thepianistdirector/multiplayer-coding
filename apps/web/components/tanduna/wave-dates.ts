/**
 * A wave's saved dates as one short label (TD-107): "Jan 6 – Jan 19, 2027",
 * "Dec 23, 2026 – Jan 5, 2027", "From Jan 6, 2027", "Until Jan 19, 2027", or null when the wave has
 * none. Calendar days are read in UTC so a reader's time zone never moves a date.
 */
export function waveDateRange(wave: { startsOn?: string; endsOn?: string }): string | null {
  const day = (value: string, withYear: boolean) =>
    new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });
  const { startsOn, endsOn } = wave;
  if (startsOn && endsOn) {
    const sameYear = startsOn.slice(0, 4) === endsOn.slice(0, 4);
    return `${day(startsOn, !sameYear)} – ${day(endsOn, true)}`;
  }
  if (startsOn) return `From ${day(startsOn, true)}`;
  if (endsOn) return `Until ${day(endsOn, true)}`;
  return null;
}
