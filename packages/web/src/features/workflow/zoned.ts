/**
 * Days and times in a chosen time zone, for scheduling a post with selects
 * rather than native date inputs: a day select, a time select in steps of 15
 * minutes, and a zone select that starts at the browser's own zone.
 */

/** The minutes east of UTC that `timeZone` is at `at`. */
export function offsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  const asUtc = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour") % 24, part("minute"), part("second"));

  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** The moment a wall clock in `timeZone` shows `day` (YYYY-MM-DD) at `time` (HH:MM), as an ISO string; null when either isn't one. */
export function zonedToIso(day: string, time: string, timeZone: string): string | null {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const clock = /^(\d{2}):(\d{2})$/.exec(time);

  if (!date || !clock) return null;
  const wall = Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]), Number(clock[1]), Number(clock[2]));
  // The zone's offset at the guess, then at the answer, which differs only across a change of the clocks.
  const first = wall - offsetMinutes(new Date(wall), timeZone) * 60_000;
  const second = wall - offsetMinutes(new Date(first), timeZone) * 60_000;

  return Number.isFinite(second) ? new Date(second).toISOString() : null;
}

/** The day (YYYY-MM-DD) and time (HH:MM) a wall clock in `timeZone` shows at `at`. */
export function zonedParts(at: Date, timeZone: string): { day: string; time: string } {
  const shifted = new Date(at.getTime() + offsetMinutes(at, timeZone) * 60_000);
  const iso = shifted.toISOString();

  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** `count` days from the day it is in `timeZone` at `now`, as YYYY-MM-DD. */
export function daysFrom(now: Date, timeZone: string, count: number): string[] {
  const [year, month, day] = zonedParts(now, timeZone).day.split("-").map(Number) as [number, number, number];

  return Array.from({ length: count }, (_, index) => new Date(Date.UTC(year, month - 1, day + index)).toISOString().slice(0, 10));
}

/**
 * The day kept when the time zone changes: `day` while it is one of the
 * `count` days from today in `timeZone`, else the nearest of them. A day
 * that is already over there would leave no time to pick.
 */
export function dayInZone(now: Date, timeZone: string, day: string, count: number): string {
  const days = daysFrom(now, timeZone, count);

  if (days.includes(day)) return day;
  return day < days[0]! ? days[0]! : days[days.length - 1]!;
}

/** Every time of day in steps of 15 minutes, as HH:MM. */
export const QUARTER_HOURS: readonly string[] = Array.from({ length: 96 }, (_, index) => `${String(Math.floor(index / 4)).padStart(2, "0")}:${String((index % 4) * 15).padStart(2, "0")}`);

/** The first quarter hour at least `leadMinutes` after `now` in `timeZone`. */
export function nextQuarterHour(now: Date, timeZone: string, leadMinutes = 15): { day: string; time: string } {
  const later = new Date(Math.ceil((now.getTime() + leadMinutes * 60_000) / 900_000) * 900_000);

  return zonedParts(later, timeZone);
}

/** "UTC+1", "UTC-3:30" or "UTC": the zone's offset at `at`. */
export function offsetLabel(at: Date, timeZone: string): string {
  const minutes = offsetMinutes(at, timeZone);

  if (minutes === 0) return "UTC";
  const sign = minutes > 0 ? "+" : "-";
  const hours = Math.floor(Math.abs(minutes) / 60);
  const rest = Math.abs(minutes) % 60;

  return `UTC${sign}${hours}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}

/** The time zones this browser knows, with `preferred` among them. */
export function timeZones(preferred: string): string[] {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];

  return [...new Set([preferred, "UTC", ...supported])].sort((a, b) => (a === preferred ? -1 : b === preferred ? 1 : a.localeCompare(b)));
}
