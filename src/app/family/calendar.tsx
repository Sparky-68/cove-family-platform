"use client";
import { FormEvent, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Repeat } from "lucide-react";
import { dayText, daysIn, eventsOn, type CalendarEvent } from "./calendar-rules";
import type { Call } from "./family";

const REPEAT_LABELS = {
  never: "Doesn't repeat",
  weekly: "Every week",
  monthly: "Every month",
  yearly: "Every year",
};
const readable = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });

export function Calendar({ call }: { call: Call }) {
  const now = new Date();
  const today = dayText(now.getFullYear(), now.getMonth(), now.getDate());
  const [events, setEvents] = useState<CalendarEvent[]>();
  const [month, setMonth] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [day, setDay] = useState(today);
  const [editing, setEditing] = useState<CalendarEvent | "new">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(method: string, query = "", body?: unknown) {
    setBusy(true);
    setError("");
    const r = await call(`/api/calendar${query}`, method, body);
    setBusy(false);
    if (!r.ok) return setError("That didn't save. Check your connection and try again.");
    setEvents((r.data as { events: CalendarEvent[] }).events);
    setEditing(undefined);
  }

  useEffect(() => {
    let alive = true;
    void call("/api/calendar").then((r) => {
      if (!alive) return;
      if (r.ok) setEvents((r.data as { events: CalendarEvent[] }).events);
      else setError("Can't load the calendar right now.");
    });
    return () => {
      alive = false;
    };
  }, [call]);

  if (!events) return <p>{error || "Loading…"}</p>;

  if (editing) {
    const e = editing === "new" ? null : editing;
    const save = (f: FormEvent<HTMLFormElement>) => {
      f.preventDefault();
      const input = Object.fromEntries(new FormData(f.currentTarget));
      if (typeof input.day === "string" && input.day) {
        const [y, m] = input.day.split("-").map(Number);
        setDay(input.day);
        setMonth({ y, m: m - 1 });
      }
      void run(e ? "PUT" : "POST", e ? `?id=${e.id}` : "", input);
    };
    return (
      <form onSubmit={save} className="event">
        <input name="title" required maxLength={120} placeholder="What's happening?" defaultValue={e?.title} />
        <label>
          Date
          <input name="day" type="date" required min="1900-01-01" max="2200-12-31" defaultValue={e?.day ?? day} />
        </label>
        <label>
          Time (optional)
          <input name="at" type="time" defaultValue={e?.at ?? ""} />
        </label>
        <label>
          Repeat
          <select name="repeats" defaultValue={e?.repeats ?? "never"}>
            {Object.entries(REPEAT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <input name="notes" maxLength={1000} placeholder="Notes (optional)" defaultValue={e?.notes} />
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>Save</button>
        {e && (
          <button type="button" className="option" disabled={busy} onClick={() => void run("DELETE", `?id=${e.id}`)}>
            {e.repeats === "never" ? "Delete" : "Delete every repeat"}
          </button>
        )}
        <button type="button" className="option" onClick={() => setEditing(undefined)}>Cancel</button>
      </form>
    );
  }

  const { y, m } = month;
  const move = (by: number) => {
    const next = new Date(Date.UTC(y, m + by, 1));
    setMonth({ y: next.getUTCFullYear(), m: next.getUTCMonth() });
  };
  // Weeks start on Monday.
  const blanks = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;
  const list = eventsOn(events, day);

  return (
    <div className="calendar">
      <div className="month">
        <button aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft /></button>
        <strong>{readable(dayText(y, m, 1), { month: "long", year: "numeric" })}</strong>
        <button aria-label="Next month" onClick={() => move(1)}><ChevronRight /></button>
      </div>
      <div className="days">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <small key={i}>{d}</small>)}
        {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: daysIn(y, m) }, (_, i) => {
          const d = dayText(y, m, i + 1);
          const count = eventsOn(events, d).length;
          return (
            <button
              key={d}
              className={`${d === day ? "picked " : ""}${d === today ? "today" : ""}`}
              aria-label={`${readable(d, { day: "numeric", month: "long" })}${count ? `, ${count} on` : ""}`}
              aria-pressed={d === day}
              onClick={() => setDay(d)}
            >
              {i + 1}
              {count > 0 && <i />}
            </button>
          );
        })}
      </div>
      <h3>{readable(day, { weekday: "long", day: "numeric", month: "long" })}</h3>
      {list.map((e) => (
        <button className="option" key={e.id} onClick={() => setEditing(e)}>
          <span className="when">{e.at ?? "All day"}</span>
          <span className="what">
            {e.title}
            {e.notes && <small>{e.notes}</small>}
          </span>
          {e.repeats !== "never" && <Repeat size={15} aria-label={REPEAT_LABELS[e.repeats]} />}
        </button>
      ))}
      {!list.length && <p>Nothing on.</p>}
      <button className="primary" onClick={() => setEditing("new")}>Add to calendar</button>
    </div>
  );
}
