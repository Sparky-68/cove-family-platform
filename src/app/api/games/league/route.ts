import { NextRequest, NextResponse } from "next/server";
import { league } from "@/app/family/game-rules";
import { pool } from "@/db";
import { error } from "@/gateway";
import { member } from "@/member";

/** Everyone's results in every finished game. */
export async function GET(req: NextRequest) {
  try {
    const who = await member(req);
    if (who instanceof Response) return who;
    const { rows } = await pool.query("SELECT kind, first, second, moves FROM games WHERE over");
    return NextResponse.json(
      { league: league(rows) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return error(503);
  }
}
