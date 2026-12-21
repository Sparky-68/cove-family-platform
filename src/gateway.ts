import { NextRequest, NextResponse } from "next/server";
import { FixedWindowRateLimiter } from "./rate-limit";
export const cookie = "__Host-cove";
export const server = process.env.SYNAPSE_URL;

// Defense-in-depth login throttling, applied in addition to Synapse's own
// /login rate limiting. In-memory only (see src/rate-limit.ts for the
// multi-instance limitation). Two scopes: a per-account budget that stops
// targeted brute force, and a per-IP budget that slows credential spraying.
export const loginAccountLimiter = new FixedWindowRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
});
export const loginIpLimiter = new FixedWindowRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 50,
});

export function allowed(req: NextRequest) {
  const origin = process.env.COVE_ORIGIN;
  return (
    server &&
    origin?.startsWith("https://") &&
    req.headers.get("sec-fetch-site") === "same-origin" &&
    (req.method === "GET" || req.headers.get("origin") === origin)
  );
}

/**
 * Best-effort client IP for rate-limit keys. Honours the edge proxy headers a
 * self-hosted COVE deployment is expected to set; falls back to "unknown"
 * (shared bucket) when none are present. Not authoritative for forensic use.
 */
export function clientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]!.trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export function error(status = 403, headers: Record<string, string> = {}) {
  return NextResponse.json(
    { errcode: "M_FORBIDDEN", error: "Request unavailable" },
    { status, headers: { "Cache-Control": "no-store", ...headers } },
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
