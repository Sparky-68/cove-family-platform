import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { buildCspHeader } from "../src/csp.ts";

describe("buildCspHeader", () => {
  const nonce = "TESTNONCE123";
  const prod = buildCspHeader(nonce, false);

  test("script-src is strict CSP: nonce + strict-dynamic, no unsafe-inline", () => {
    const scriptSrc = prod
      .split("; ")
      .find((d) => d.startsWith("script-src "));
    assert.ok(scriptSrc, "script-src must be present");
    assert.match(scriptSrc, /'nonce-TESTNONCE123'/);
    assert.match(scriptSrc, /'strict-dynamic'/);
    assert.doesNotMatch(scriptSrc, /'unsafe-inline'/);
    // The standalone token only: 'wasm-unsafe-eval' legitimately contains
    // the substring and must not trip this check.
    assert.doesNotMatch(scriptSrc, /'unsafe-eval'/);
  });

  test("wasm-unsafe-eval stays for the Matrix Rust crypto WASM module", () => {
    assert.match(prod, /script-src [^;]*'wasm-unsafe-eval'/);
  });

  test("every non-script directive matches the reviewed policy", () => {
    assert.match(prod, /^default-src 'self'/);
    assert.match(prod, /object-src 'none'/);
    assert.match(prod, /frame-ancestors 'none'/);
    assert.match(prod, /base-uri 'none'/);
    assert.match(prod, /form-action 'self'/);
    assert.match(prod, /img-src 'self' data: blob:/);
    assert.match(prod, /media-src 'self' blob:/);
    assert.match(prod, /style-src 'self' 'unsafe-inline'/);
    assert.match(prod, /worker-src 'self'(;|$)/);
  });

  test("default-src keeps pages same-origin (connect-src falls back to it)", () => {
    assert.doesNotMatch(prod, /connect-src/);
    assert.match(prod, /^default-src 'self';/);
  });

  test("development adds unsafe-eval only in development", () => {
    const dev = buildCspHeader(nonce, true);
    assert.match(dev, /script-src [^;]*'unsafe-eval'/);
    assert.doesNotMatch(prod, /'unsafe-eval'/);
  });

  test("the nonce value appears exactly once and only as a nonce", () => {
    const occurrences = prod.split(nonce).length - 1;
    assert.equal(occurrences, 1);
  });
});
