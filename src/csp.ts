/**
 * Content Security Policy construction for COVE web pages.
 *
 * This mirrors the policy previously pinned in next.config.ts, with exactly
 * one change: script-src is strict CSP — a per-request nonce plus
 * 'strict-dynamic', so inline scripts and runtime-loaded bundles are allowed
 * only when the trusted framework emitted them. `'unsafe-inline'` is NOT
 * present in script-src. 'wasm-unsafe-eval' is required to compile the Matrix
 * Rust crypto WASM module; it is not an inline-script allowance. 'self' is
 * kept as a fallback for clients that predate nonce support; CSP3 clients
 * ignore it when 'strict-dynamic' is present.
 *
 * default-src 'self' also pins connect-src, so pages cannot fetch or beacon
 * to third-party origins. style-src keeps 'unsafe-inline': Tailwind and React
 * emit style attributes and inline style tags, and CSS injection is a much
 * smaller risk than script execution. This is a documented residual.
 */

export function buildCspHeader(nonce: string, isDev: boolean): string {
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    "'wasm-unsafe-eval'",
    // React's development debugger uses eval; production never needs it.
    ...(isDev ? ["'unsafe-eval'"] : []),
  ].join(" ");
  return [
    "default-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    // The notification service worker (public/sw.js). Named explicitly because
    // 'strict-dynamic' makes the script-src fallback ignore 'self'.
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `script-src ${scriptSrc}`,
  ].join("; ");
}
