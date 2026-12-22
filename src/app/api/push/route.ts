import { NextRequest, NextResponse } from "next/server";
import { allowed, error, readSession, server } from "@/gateway";
import { PUSH_APP_ID, parseSubscription, pusherBody, pushkeyFor } from "@/push-protocol";
import { vapid } from "@/vapid";

const noStore = { headers: { "Cache-Control": "no-store" } };

function setPusher(token: string, body: unknown) {
  return fetch(`${server}/_matrix/client/v3/pushers/set`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
}

/** The public key a browser needs before it can subscribe. */
export async function GET(req: NextRequest) {
  if (!allowed(req) || !readSession(req)) return error(401);
  const keys = vapid();
  if (!keys || !process.env.PUSH_GATEWAY_URL) return error(404);
  return NextResponse.json({ publicKey: keys.publicKey }, noStore);
}

async function change(req: NextRequest, on: boolean) {
  const token = readSession(req);
  if (!allowed(req) || !token) return error(401);
  const gateway = process.env.PUSH_GATEWAY_URL;
  if (!gateway) return error(404);
  let subscription;
  try {
    subscription = parseSubscription(await req.json());
  } catch {}
  if (!subscription) return error(400);
  try {
    const r = await setPusher(
      token,
      on
        ? pusherBody(subscription, gateway)
        : { app_id: PUSH_APP_ID, pushkey: pushkeyFor(subscription.endpoint), kind: null },
    );
    return r.ok ? NextResponse.json({ on }, noStore) : error(r.status === 401 ? 401 : 502);
  } catch {
    return error(503);
  }
}
export const POST = (req: NextRequest) => change(req, true);
export const DELETE = (req: NextRequest) => change(req, false);
