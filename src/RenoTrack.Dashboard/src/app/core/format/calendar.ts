/**
 * A local calendar date as `yyyy-MM-dd`.
 *
 * **Not `toISOString()`**, which converts to UTC first and can shift the date across midnight: a
 * request for "today" made at 01:00 in Berlin would ask for yesterday.
 */
export function isoDate(value: Date): string {
  const month = `${value.getMonth() + 1}`.padStart(2, '0');
  const day = `${value.getDate()}`.padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
}

/** Local midnight, `days` after the day of `date`. */
export function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** Whole days that have passed since an instant. */
export function daysSince(instant: string, now = new Date()): number {
  return Math.floor((now.getTime() - new Date(instant).getTime()) / 86_400_000);
}

/** Whether a `datetime-local` value lies before now. */
export function isPast(localDateTime: string, now = new Date()): boolean {
  return localDateTime !== '' && new Date(localDateTime).getTime() < now.getTime();
}
