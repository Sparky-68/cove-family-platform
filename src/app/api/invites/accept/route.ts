import { readFileSync } from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/db";
import { allowed, clientIp, server } from "@/gateway";
import { FixedWindowRateLimiter } from "@/rate-limit";
import { isValidDisplayName, isValidPassword, isValidToken, isValidUsername } from "../protocol";
import { hashToken, registrationMac } from "../tokens";

// Tokens are 256-bit, so this only limits noise.
const limiter = new FixedWindowRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 });

function fail(status: number, message: string) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  if (!allowed(req) || req.headers.get("content-type") !== "application/json")
    return fail(403, "Request unavailable.");
  if (limiter.consume(clientIp(req)).limited)
    return fail(429, "Too many tries. Wait 15 minutes.");
  const body = await req.json().catch(() => null);
  const { token, username, password, displayName } = body ?? {};
  if (!isValidToken(token)) return fail(400, "This invite link is not valid.");
  if (!isValidUsername(username))
    return fail(400, "Username: lower-case letters, numbers, dots or dashes.");
  if (!isValidPassword(password))
    return fail(400, "Password must be at least 16 characters.");
  if (!isValidDisplayName(displayName)) return fail(400, "Enter your name.");

  let id: string | undefined;
  try {
    const secretFile = process.env.REGISTRATION_SECRET_FILE;
    if (!secretFile) return fail(503, "Invites are not set up on this server.");
    const secret = readFileSync(secretFile, "utf8").trim();
    // Claim first, atomically, so one link can never create two accounts.
    const claim = await pool.query(
      `UPDATE invites SET used_at = now(), used_by = $2
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING id`,
      [hashToken(token), username],
    );
    id = claim.rows[0]?.id;
    if (!id) return fail(410, "This invite has been used or has expired.");

    const url = `${server}/_synapse/admin/v1/register`;
    const opts = () => ({ signal: AbortSignal.timeout(12000), redirect: "error" as const });
    const { nonce } = await (await fetch(url, opts())).json();
    const r = await fetch(url, {
      ...opts(),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nonce,
        username,
        password,
        displayname: displayName.trim(),
        admin: false,
        inhibit_login: true,
        mac: registrationMac(secret, nonce, username, password),
      }),
    });
    if (r.ok) return NextResponse.json({ created: true });
    const { errcode } = await r.json().catch(() => ({}));
    await release(id);
    return errcode === "M_USER_IN_USE"
      ? fail(409, "That username is taken. Pick another.")
      : fail(502, "Could not create the account. Try again.");
  } catch {
    if (id) await release(id);
    return fail(503, "Could not create the account. Try again.");
  }
}

async function release(id: string) {
  await pool
    .query("UPDATE invites SET used_at = NULL, used_by = NULL WHERE id = $1", [id])
    .catch(() => {});
}
