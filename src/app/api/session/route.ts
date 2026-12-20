import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { allowed, cookie, error, server, serverName, readSession } from "@/gateway";
import { lifecycleStore } from "@/db/lifecycle";

const DEVICE_ID_PATTERN = /^COVE_[A-F0-9]{32}$/;

type SessionDependencies = {
  lifecycle: typeof lifecycleStore;
  fetchImpl: typeof fetch;
  enforcementEnabled: boolean;
};

export function createSessionPost({ lifecycle, fetchImpl, enforcementEnabled }: SessionDependencies) {
  return async function POST(req: NextRequest) {
  if (!allowed(req) || req.headers.get("content-type") !== "application/json")
    return error();
  try {
    const { user, password, deviceId } = await req.json();
    const matrixUserId =
      typeof user === "string" &&
      /^[a-z0-9._=-]{1,64}$/.test(user) &&
      typeof serverName === "string" &&
      /^[a-z0-9.-]{1,253}$/.test(serverName)
        ? `@${user}:${serverName}`
        : null;
    if (
      !matrixUserId ||
      !/^@[a-z0-9._=-]{1,64}:[a-z0-9.-]{1,253}$/.test(matrixUserId) ||
      !server ||
      typeof password !== "string" ||
      !password ||
      password.length > 512 ||
      typeof deviceId !== "string" ||
      !DEVICE_ID_PATTERN.test(deviceId)
    )
      return error(400);
    // This rollout gate stays off until crypto continuity and explicit
    // enrollment have been reviewed; setting it cannot prove either property.
    if (enforcementEnabled) {
      const requestId = randomUUID();
      let failureCategory = "lifecycle_database_failure";
      try {
        const state = await lifecycle.checkDevice(matrixUserId, deviceId);
        if (state === "revoked") {
          failureCategory = "lifecycle_audit_failure";
          await lifecycle.recordDecision(matrixUserId, deviceId, "login_denied_revoked");
          return error(403);
        }
        if (state === "unknown") {
          failureCategory = "lifecycle_audit_failure";
          await lifecycle.recordUnknownDenial(matrixUserId, deviceId, requestId);
          return error(403);
        }
        if (state === "mismatch") {
          failureCategory = "lifecycle_audit_failure";
          await lifecycle.recordMismatchDenial(matrixUserId, deviceId, requestId);
          return error(403);
        }
        if (state !== "active") return error(403);
        failureCategory = "lifecycle_audit_failure";
        await lifecycle.recordDecision(matrixUserId, deviceId, "login_allowed");
      } catch {
        console.error(JSON.stringify({
          event: "cove_lifecycle_login_failure",
          category: failureCategory,
          request_id: requestId,
        }));
        return error(503);
      }
    }
    const r = await fetchImpl(`${server}/_matrix/client/v3/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "m.login.password",
        identifier: { type: "m.id.user", user: matrixUserId },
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
      user_id !== matrixUserId ||
      device_id !== deviceId
    ) {
      if (typeof access_token === "string" && access_token) {
        try {
          await fetchImpl(`${server}/_matrix/client/v3/logout`, {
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
    res.cookies.set(cookie, JSON.stringify([device_id, access_token]), {
      secure: true,
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      maxAge: 28800,
    });
    return res;
  } catch {
    return error(503);
  }
  };
}

export const POST = createSessionPost({
  lifecycle: lifecycleStore,
  fetchImpl: fetch,
  // Crypto continuity and explicit enrollment are unresolved; remain disabled.
  enforcementEnabled: false,
});
export async function DELETE(req: NextRequest) {
  if (!allowed(req)) return error();
  const token = readSession(req);
  if (!token) return error(401);
  let revoked = false;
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
