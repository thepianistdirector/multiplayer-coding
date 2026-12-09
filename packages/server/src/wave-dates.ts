/**
 * Optional wave dates (TD-107): calendar days written YYYY-MM-DD, never times or time zones.
 * A wave may carry a start, an end, both or neither; an end never comes before its start.
 * Absent dates are omitted rather than stored as null, so a plan without dates keeps the exact
 * shape (and snapshot hash) it had before dates existed.
 */
export interface WaveDates {
  startsOn?: string;
  endsOn?: string;
}

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !CALENDAR_DAY.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

/** Valid when each present date is a real calendar day and the end is not before the start. */
export function validWaveDates(wave: { startsOn?: unknown; endsOn?: unknown }): boolean {
  if (wave.startsOn !== undefined && !isCalendarDay(wave.startsOn)) return false;
  if (wave.endsOn !== undefined && !isCalendarDay(wave.endsOn)) return false;
  return !(typeof wave.startsOn === 'string' && typeof wave.endsOn === 'string' && wave.endsOn < wave.startsOn);
}

/** Only the dates a wave actually carries, so absent dates stay absent. */
export function waveDates(wave: WaveDates): WaveDates {
  return {
    ...(wave.startsOn === undefined ? {} : { startsOn: wave.startsOn }),
    ...(wave.endsOn === undefined ? {} : { endsOn: wave.endsOn }),
  };
}
