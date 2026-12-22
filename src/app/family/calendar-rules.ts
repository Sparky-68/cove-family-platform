/**
 * Calendar rules shared by the server, the page and the tests. Days are plain
 * "2026-12-25" text and times "18:30": what's on the kitchen wall, with no
 * time zones to shift a birthday by a day.
 */
export const REPEATS = ["never", "weekly", "monthly", "yearly"] as const;
export type Repeats = (typeof REPEATS)[number];

export type CalendarEvent = {
  id: string;
  title: string;
  day: string;
  at: string | null;
  repeats: Repeats;
  notes: string;
  created_by: string;
};
export type EventInput = Omit<CalendarEvent, "id" | "created_by">;

const pad = (n: number) => String(n).padStart(2, "0");
export const dayText = (year: number, month: number, date: number) =>
  `${year}-${pad(month + 1)}-${pad(date)}`;
export const daysIn = (year: number, month: number) =>
  new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
const parts = (day: string) => day.split("-").map(Number) as [number, number, number];

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const [y, m, d] = parts(value);
  return y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m - 1);
}

export function parseEvent(value: unknown): EventInput | null {
  const v = (value ?? {}) as Record<string, unknown>;
  const title = typeof v.title === "string" ? v.title.trim() : "";
  const notes = typeof v.notes === "string" ? v.notes.trim() : "";
  const at = v.at || null;
  if (
    !title ||
    title.length > 120 ||
    notes.length > 1000 ||
    (title + notes).includes("\0") ||
    !isDay(v.day) ||
    (at !== null && !(typeof at === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(at))) ||
    !REPEATS.includes(v.repeats as Repeats)
  )
    return null;
  return { title, notes, day: v.day, at: at as string | null, repeats: v.repeats as Repeats };
}

/** Does the event fall on this day? Short months use their last day. */
export function occursOn(event: Pick<CalendarEvent, "day" | "repeats">, day: string): boolean {
  if (day < event.day) return false;
  if (day === event.day) return true;
  const [y, m, d] = parts(day);
  const [, m0, d0] = parts(event.day);
  const sameDate = d === Math.min(d0, daysIn(y, m - 1));
  switch (event.repeats) {
    case "weekly":
      return (Date.parse(day) - Date.parse(event.day)) % (7 * 86_400_000) === 0;
    case "monthly":
      return sameDate;
    case "yearly":
      return m === m0 && sameDate;
    default:
      return false;
  }
}

export const eventsOn = (events: CalendarEvent[], day: string) =>
  events
    .filter((e) => occursOn(e, day))
    .sort((a, b) => (a.at ?? "").localeCompare(b.at ?? "") || a.title.localeCompare(b.title));
