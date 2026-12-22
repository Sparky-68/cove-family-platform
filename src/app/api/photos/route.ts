import { NextRequest, NextResponse } from "next/server";
import { mediaPath } from "@/app/photo-crypto";
import { allowed, error, readSession, server } from "@/gateway";

/**
 * Carries chat photos to and from Synapse's media store. Photos are encrypted
 * on the phone (src/app/photo-crypto.ts), so this only ever handles ciphertext.
 */
const MAX_BYTES = 8 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const token = readSession(req);
  if (!allowed(req) || !token) return error(401);
  if (Number(req.headers.get("content-length") ?? Infinity) > MAX_BYTES) return error(413);
  try {
    const body = await req.arrayBuffer();
    if (!body.byteLength || body.byteLength > MAX_BYTES) return error(413);
    const r = await fetch(`${server}/_matrix/media/v3/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
      body,
      signal: AbortSignal.timeout(60000),
      redirect: "error",
    });
    if (!r.ok) return error(r.status === 401 || r.status === 429 ? r.status : 502);
    const { content_uri } = await r.json();
    return NextResponse.json({ content_uri }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return error(503);
  }
}

export async function GET(req: NextRequest) {
  const token = readSession(req);
  if (!allowed(req) || !token) return error(401);
  const path = mediaPath(`mxc://${req.nextUrl.searchParams.get("file")}`);
  if (!path) return error(400);
  try {
    const r = await fetch(`${server}/_matrix/client/v1/media/download/${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: req.signal,
      redirect: "error",
      cache: "no-store",
    });
    if (!r.ok) return error([401, 404].includes(r.status) ? r.status : 502);
    return new Response(r.body, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment",
        // The browser may keep the encrypted copy; it can never change.
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch {
    return error(503);
  }
}
