import test from "node:test";
import assert from "node:assert/strict";
import { eventsOn, isDay, occursOn, parseEvent } from "../src/app/family/calendar-rules.ts";
import { league, play } from "../src/app/family/game-rules.ts";

const on = (day, repeats, when) => occursOn({ day, repeats }, when);

test("repeats land on the right days", () => {
  assert.ok(on("2026-12-25", "never", "2026-12-25"));
  assert.ok(!on("2026-12-25", "never", "2027-12-25"));
  assert.ok(on("2026-12-25", "yearly", "2030-12-25"));
  assert.ok(!on("2026-12-25", "yearly", "2025-12-25"), "not before it starts");
  assert.ok(on("2026-03-23", "weekly", "2026-03-30"), "across the clocks changing");
  assert.ok(!on("2026-03-23", "weekly", "2026-03-31"));
});
test("short months use their last day", () => {
  assert.ok(on("2024-02-29", "yearly", "2027-02-28"));
  assert.ok(on("2024-02-29", "yearly", "2028-02-29"));
  assert.ok(!on("2024-02-29", "yearly", "2028-02-28"));
  assert.ok(on("2026-01-31", "monthly", "2026-04-30"));
  assert.ok(!on("2026-01-31", "monthly", "2026-05-30"));
});
test("event input is checked", () => {
  const good = { title: " Dentist ", day: "2026-12-30", at: "09:30", repeats: "never", notes: "" };
  assert.equal(parseEvent(good).title, "Dentist");
  assert.equal(parseEvent({ ...good, at: "" }).at, null);
  for (const bad of [{ title: " " }, { day: "2026-02-30" }, { at: "25:00" }, { repeats: "daily" }, { title: "a\0b" }, { notes: "x".repeat(1001) }])
    assert.equal(parseEvent({ ...good, ...bad }), null, JSON.stringify(bad));
  assert.equal(parseEvent(null), null);
  assert.ok(!isDay("2026-13-01"));
});
test("all-day events come first", () => {
  const e = (title, at) => ({ title, at, day: "2026-12-25", repeats: "never" });
  assert.deepEqual(eventsOn([e("b", "18:00"), e("a", "09:00"), e("c", null)], "2026-12-25").map((x) => x.title), ["c", "a", "b"]);
});

test("Connect 4 wins every way", () => {
  assert.equal(play("connect4", [0, 0, 1, 1, 2, 2, 3]).winner, 0, "across");
  assert.equal(play("connect4", [0, 1, 0, 1, 0, 1, 0]).winner, 0, "up");
  assert.equal(play("connect4", [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]).winner, 0, "diagonal up");
  assert.equal(play("connect4", [6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3]).winner, 0, "diagonal down");
  assert.equal(play("connect4", [6, 0, 6, 1, 5, 2, 5, 3]).winner, 1, "second player");
});
test("a line doesn't wrap round the edge of the board", () => {
  assert.equal(play("connect4", [4, 0, 5, 1, 6, 2, 6]).winner, null);
});
test("illegal moves are refused", () => {
  assert.equal(play("connect4", [0, 0, 0, 0, 0, 0, 0]), null, "full column");
  for (const bad of [7, -1, 1.5, "1", undefined, null]) assert.equal(play("connect4", [bad]), null);
  assert.equal(play("connect4", [0, 0, 1, 1, 2, 2, 3, 3]), null, "after a win");
  assert.equal(play("noughts", [4, 4]), null, "taken square");
});
test("noughts and crosses can be won or drawn", () => {
  assert.equal(play("noughts", [0, 3, 1, 4, 2]).winner, 0);
  const draw = play("noughts", [0, 1, 2, 4, 3, 5, 7, 6, 8]);
  assert.equal(draw.winner, null);
  assert.ok(draw.over);
});

test("the league ranks by wins, then fewest losses, one table per game", () => {
  const win = [0, 0, 1, 1, 2, 2, 3];
  const g = (first, second, moves, kind = "connect4") => ({ kind, first, second, moves });
  const t = league([
    g("ann", "bob", win),
    g("ann", "cat", win),
    g("cat", "bob", win),
    g("bob", "ann", [0]),
    g("ann", "bob", [0, 1, 2, 4, 3, 5, 7, 6, 8], "noughts"),
  ]);
  assert.deepEqual(t.connect4, [
    { name: "ann", won: 2, drawn: 0, lost: 0 },
    { name: "cat", won: 1, drawn: 0, lost: 1 },
    { name: "bob", won: 0, drawn: 0, lost: 2 },
  ]);
  assert.deepEqual(t.noughts.map((s) => s.drawn), [1, 1]);
});
