import { NextRequest, NextResponse } from "next/server";
import { parseEvent } from "@/app/family/calendar-rules";
import { isValidInviteId as isId } from "@/app/api/invites/protocol";
import { pool } from "@/db";
import { error } from "@/gateway";
import { member } from "@/member";

/** One calendar for the whole family: everyone sees and can change everything. */
const noStore = { headers: { "Cache-Control": "no-store" } };
const COLUMNS =
  "id, title, to_char(day, 'YYYY-MM-DD') AS day, to_char(at, 'HH24:MI') AS at, repeats, notes, created_by";

async function handle(req: NextRequest) {
  try {
    const who = await member(req);
    if (who instanceof Response) return who;
    const id = req.nextUrl.searchParams.get("id");
    if (req.method !== "GET" && req.method !== "POST" && !isId(id)) return error(400);
    if (req.method === "DELETE") {
      await pool.query("DELETE FROM calendar_events WHERE id = $1", [id]);
    } else if (req.method !== "GET") {
      const e = parseEvent(await req.json().catch(() => null));
      if (!e) return error(400);
      const values = [e.title, e.day, e.at, e.repeats, e.notes];
      if (req.method === "POST")
        await pool.query(
          `INSERT INTO calendar_events (title, day, at, repeats, notes, created_by)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [...values, who.name],
        );
      else {
        const { rowCount } = await pool.query(
          `UPDATE calendar_events SET title = $1, day = $2, at = $3, repeats = $4, notes = $5
           WHERE id = $6`,
          [...values, id],
        );
        if (!rowCount) return error(404);
      }
    }
    const { rows } = await pool.query(
      `SELECT ${COLUMNS} FROM calendar_events ORDER BY calendar_events.day LIMIT 5000`,
    );
    return NextResponse.json({ events: rows }, noStore);
  } catch {
    return error(503);
  }
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
