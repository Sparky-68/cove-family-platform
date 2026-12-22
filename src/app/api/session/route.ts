import { NextRequest, NextResponse } from "next/server";
import {
  allowed,
  clientIp,
  cookie,
  error,
  loginAccountLimiter,
  loginIpLimiter,
  server,
  readSession,
} from "@/gateway";
import { forgetDevice } from "@/phones";

const DEVICE_ID_PATTERN = /^COVE_[A-F0-9]{32}$/;

const EIGHT_HOURS = 8 * 60 * 60;
// Installed apps stay signed in, renewed each time they are opened.
const THIRTY_DAYS = 30 * 24 * 60 * 60;

function setSession(res: NextResponse, device: string, token: string, maxAge: number) {
  res.cookies.set(cookie, JSON.stringify([device, token]), {
    secure: true,
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge,
  });
  return res;
}

/** Reopen an installed app: check its session still works and renew it. */
export async function GET(req: NextRequest) {
  const token = readSession(req);
  if (!allowed(req) || !token) return error(401);
  try {
    const r = await fetch(`${server}/_matrix/client/v3/account/whoami`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
      redirect: "error",
      cache: "no-store",
    });
    // Only Synapse rejecting the token means signed out. While it is still
    // starting up, say so instead of sending people to the password screen.
    if (!r.ok) return error(r.status === 401 ? 401 : 503);
    const { user_id, device_id } = await r.json();
    if (typeof user_id !== "string" || device_id !== req.headers.get("X-Cove-Device"))
      return error(401);
    const res = NextResponse.json(
      { user_id, device_id },
      { headers: { "Cache-Control": "no-store" } },
    );
    return setSession(res, device_id, token, THIRTY_DAYS);
  } catch {
    return error(503);
  }
}

export async function POST(req: NextRequest) {
  if (!allowed(req) || req.headers.get("content-type") !== "application/json")
    return error();
  // Per-IP budget first: throttles malformed floods and credential spraying
  // across many accounts before we even parse the body.
  const ip = clientIp(req);
  const ipResult = loginIpLimiter.consume(ip);
  if (ipResult.limited)
    return error(429, { "Retry-After": String(ipResult.retryAfter) });
  try {
    const { user, password, deviceId, stay } = await req.json();
    if (
      typeof user !== "string" ||
      !/^[a-z0-9._=-]{1,64}$/.test(user) ||
      typeof password !== "string" ||
      !password ||
      password.length > 512 ||
      typeof deviceId !== "string" ||
      !DEVICE_ID_PATTERN.test(deviceId)
    )
      return error(400);
    // Per-account budget: throttles targeted brute force on one account. The
    // same generic 429 shape is returned regardless of whether the account
    // exists, so the response does not reveal account existence.
    const accountResult = loginAccountLimiter.consume(
      `${ip}:${user.toLowerCase()}`,
    );
    if (accountResult.limited)
      return error(429, { "Retry-After": String(accountResult.retryAfter) });
    const r = await fetch(`${server}/_matrix/client/v3/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "m.login.password",
        identifier: { type: "m.id.user", user },
        password,
        device_id: deviceId,
        initial_device_display_name: "COVE Web",
      }),
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    });
    if (!r.ok) return error(r.status === 429 ? 429 : 401);
    const { user_id, device_id, access_token } = await r.json();

    // Never discard a token for a session Synapse created under an unexpected
    // identity. Best-effort revoke it before returning a gateway error.
    if (
      typeof user_id !== "string" ||
      typeof device_id !== "string" ||
      typeof access_token !== "string" ||
      !access_token ||
      device_id !== deviceId
    ) {
      if (typeof access_token === "string" && access_token) {
        try {
          await fetch(`${server}/_matrix/client/v3/logout`, {
            method: "POST",
            headers: { Authorization: `Bearer ${access_token}` },
            signal: AbortSignal.timeout(8000),
            redirect: "error",
          });
        } catch {
          // Do not expose or log the upstream credential.
        }
      }
      return error(502);
    }

    const res = NextResponse.json(
      { user_id, device_id },
      { headers: { "Cache-Control": "no-store" } },
    );
    return setSession(res, device_id, access_token, stay === true ? THIRTY_DAYS : EIGHT_HOURS);
  } catch {
    return error(503);
  }
}
export async function DELETE(req: NextRequest) {
  if (!allowed(req)) return error();
  const token = readSession(req);
  if (!token) return error(401);
  let revoked = false;
  await forgetDevice(req.headers.get("X-Cove-Device")!).catch(() => {});
  try {
    const r = await fetch(`${server}/_matrix/client/v3/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    revoked = r.ok || r.status === 401;
  } catch {}
  const res = NextResponse.json({ revoked });
  res.cookies.set(cookie, "", {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "strict",
    maxAge: 0,
  });
  return res;
}
