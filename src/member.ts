import type { NextRequest } from "next/server";
import { allowed, error, readSession, server } from "./gateway";

/** The signed-in family member behind a request, or the error to return. */
export async function member(
  req: NextRequest,
): Promise<{ name: string; domain: string; token: string } | Response> {
  const token = readSession(req);
  if (!allowed(req) || !token) return error(401);
  const r = await fetch(`${server}/_matrix/client/v3/account/whoami`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
    cache: "no-store",
  });
  if (!r.ok) return error(r.status === 401 ? 401 : 503);
  const [, name, domain] = /^@([^:]+):(.+)$/.exec(String((await r.json()).user_id)) ?? [];
  return name ? { name, domain, token } : error(401);
}
