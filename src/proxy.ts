import { NextRequest, NextResponse } from "next/server";
import { buildCspHeader } from "./csp";

/**
 * Per-request CSP with a fresh nonce (Next.js 16 proxy convention).
 *
 * Next.js reads the 'nonce-...' value from the Content-Security-Policy header
 * during server-side rendering and applies it automatically to framework
 * scripts, bundles and its inline scripts. The page is force-dynamic, so a
 * fresh nonce is generated for every view; no nonce is ever baked into a
 * static artifact.
 *
 * API routes and static assets are excluded by the matcher below: JSON
 * responses execute no scripts, and CSP on immutable bundles is unnecessary
 * for this deployment.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCspHeader(nonce, process.env.NODE_ENV === "development");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
