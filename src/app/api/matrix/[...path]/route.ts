import { NextRequest } from "next/server";
import { allowed, error, server, readSession } from "@/gateway";
import { isPermittedRoomSend } from "../verification";
async function proxy(req: NextRequest) {
  const token = readSession(req);
  if (!allowed(req) || !token) return error(401);
  const path = req.nextUrl.pathname.slice("/api/matrix".length);
  let body: ArrayBuffer | undefined;
  try {
    body = req.method === "GET" ? undefined : await req.arrayBuffer();
  } catch {
    return error(400);
  }
  // Plaintext-send gate: rejects encoded path separators and any room send
  // that is not exactly m.room.encrypted or native verification traffic.
  if (!isPermittedRoomSend(path, req.method, body)) return error();
  if (
    !/^\/_matrix\/client\/(versions$|(?:v3|r0|v1|unstable)\/(?:sync|rooms|keys|sendToDevice|user|user_directory|devices|pushrules|account|createRoom|join|profile|room_keys|rtc|voip|capabilities|presence|org\.matrix\.[\w.]+)(?:\/|$))/.test(
      path,
    ) ||
    req.nextUrl.searchParams.has("access_token")
  )
    return error();
  try {
    const r = await fetch(server + path + req.nextUrl.search, {
      method: req.method,
      body,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      redirect: "error",
      signal: req.signal,
    });
    if (r.status >= 500) return error(502);
    return new Response(r.body, {
      status: r.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return error(503);
  }
}
export { proxy as GET, proxy as POST, proxy as PUT, proxy as DELETE };
