import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/db";
import { allowed, error, server, readSession } from "@/gateway";
import { inviteExpiry, isValidInviteId } from "./protocol";
import { generateToken, hashToken } from "./tokens";

const noStore = { headers: { "Cache-Control": "no-store" } };

/** The signed-in username, only if it is listed in COVE_ADMINS. */
async function admin(req: NextRequest): Promise<string | Response> {
  const token = readSession(req);
  if (!allowed(req) || !token) return error(401);
  const r = await fetch(`${server}/_matrix/client/v3/account/whoami`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!r.ok) return error(401);
  const { user_id } = await r.json();
  const name = /^@([^:]+):/.exec(String(user_id))?.[1];
  const admins = (process.env.COVE_ADMINS ?? "").split(",").map((a) => a.trim());
  return name && admins.includes(name) ? name : error(403);
}

export async function GET(req: NextRequest) {
  try {
    const user = await admin(req);
    if (typeof user !== "string") return user;
    const { rows } = await pool.query(
      `SELECT id, expires_at FROM invites
       WHERE used_at IS NULL AND expires_at > now() ORDER BY created_at DESC`,
    );
    return NextResponse.json({ invites: rows }, noStore);
  } catch {
    return error(503);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await admin(req);
    if (typeof user !== "string") return user;
    const token = generateToken();
    await pool.query(
      "INSERT INTO invites (token_hash, created_by, expires_at) VALUES ($1, $2, $3)",
      [hashToken(token), user, inviteExpiry()],
    );
    return NextResponse.json({ token }, noStore);
  } catch {
    return error(503);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await admin(req);
    if (typeof user !== "string") return user;
    const id = req.nextUrl.searchParams.get("id");
    if (!isValidInviteId(id)) return error(400);
    await pool.query("DELETE FROM invites WHERE id = $1 AND used_at IS NULL", [id]);
    return NextResponse.json({ cancelled: true }, noStore);
  } catch {
    return error(503);
  }
}
