import { NextRequest } from "next/server";
import { allowed, error, server, readSession } from "@/gateway";
async function proxy(req: NextRequest) {
  const token = readSession(req);
  if (!allowed(req) || !token) return error(401);
  const path = req.nextUrl.pathname.slice("/api/matrix".length);
  if (path.includes("/send/") && !path.includes("/send/m.room.encrypted/"))
    return error();
  if (
    !/^\/_matrix\/client\/(versions$|(?:v3|r0|v1|unstable)\/(?:sync|rooms|keys|sendToDevice|user|devices|pushrules|account|createRoom|join|profile|room_keys|rtc|voip|capabilities|presence|org\.matrix\.[\w.]+)(?:\/|$))/.test(
      path,
    ) ||
    req.nextUrl.searchParams.has("access_token")
  )
    return error();
  try {
    const r = await fetch(server + path + req.nextUrl.search, {
      method: req.method,
      body: req.method === "GET" ? undefined : await req.arrayBuffer(),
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
