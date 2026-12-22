import { NextRequest, NextResponse } from "next/server";
import { isKind, play, type Kind } from "@/app/family/game-rules";
import { isValidInviteId as isId, isValidUsername } from "@/app/api/invites/protocol";
import { pool } from "@/db";
import { error, server } from "@/gateway";
import { member } from "@/member";
import { nudge } from "@/phones";

const noStore = { headers: { "Cache-Control": "no-store" } };
type Row = { kind: Kind; first: string; second: string; moves: number[] };

async function handle(req: NextRequest) {
  try {
    const who = await member(req);
    if (who instanceof Response) return who;
    const me = who.name;
    if (req.method === "POST") {
      const { kind, opponent } = await req.json().catch(() => ({}));
      if (!isKind(kind) || !isValidUsername(opponent) || opponent === me) return error(400);
      const found = await fetch(
        `${server}/_matrix/client/v3/profile/${encodeURIComponent(`@${opponent}:${who.domain}`)}`,
        {
          headers: { Authorization: `Bearer ${who.token}` },
          signal: AbortSignal.timeout(8000),
          redirect: "error",
        },
      );
      if (!found.ok) return error(404);
      // Whoever starts the game moves first.
      await pool.query("INSERT INTO games (kind, first, second) VALUES ($1, $2, $3)", [
        kind,
        me,
        opponent,
      ]);
    } else if (req.method !== "GET") {
      const id = req.nextUrl.searchParams.get("id");
      if (!isId(id)) return error(400);
      if (req.method === "DELETE") {
        // Finished games count in the league, so they stay.
        await pool.query("DELETE FROM games WHERE id = $1 AND NOT over AND $2 IN (first, second)", [id, me]);
      } else {
        const { move, after } = await req.json().catch(() => ({}));
        const { rows } = await pool.query<Row>(
          "SELECT kind, first, second, moves FROM games WHERE id = $1 AND $2 IN (first, second)",
          [id, me],
        );
        const game = rows[0];
        if (!game) return error(404);
        const before = play(game.kind, game.moves);
        const next = play(game.kind, [...game.moves, move]);
        if (
          after !== game.moves.length ||
          !next ||
          [game.first, game.second][before!.turn] !== me
        )
          return error(409);
        // The length check stops a double tap from playing twice.
        const { rowCount } = await pool.query(
          `UPDATE games SET moves = moves || $2::int, over = $3, updated_at = now()
           WHERE id = $1 AND cardinality(moves) = $4`,
          [id, move, next.over, after],
        );
        if (!rowCount) return error(409);
        void nudge(me === game.first ? game.second : game.first).catch(() => {});
      }
    }
    const { rows } = await pool.query(
      `SELECT id, kind, first, second, moves, over FROM games
       WHERE $1 IN (first, second) AND (NOT over OR updated_at > now() - interval '7 days')
       ORDER BY over, updated_at DESC LIMIT 100`,
      [me],
    );
    return NextResponse.json({ me, games: rows }, noStore);
  } catch {
    return error(503);
  }
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
