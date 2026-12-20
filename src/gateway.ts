import { NextRequest, NextResponse } from "next/server";
export const cookie = "__Host-cove";
export const server = process.env.SYNAPSE_URL;
export const serverName = process.env.SYNAPSE_SERVER_NAME;
export function allowed(req: NextRequest) {
  const origin = process.env.COVE_ORIGIN;
  return (
    server &&
    origin?.startsWith("https://") &&
    req.headers.get("sec-fetch-site") === "same-origin" &&
    (req.method === "GET" || req.headers.get("origin") === origin)
  );
}
export function error(status = 403) {
  return NextResponse.json(
    { errcode: "M_FORBIDDEN", error: "Request unavailable" },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export function readSession(req: NextRequest): string | undefined {
  try {
    const [id, token] = JSON.parse(req.cookies.get(cookie)?.value || "");
    return id && id === req.headers.get("X-Cove-Device") ? token : undefined;
  } catch {
    return undefined;
  }
}
