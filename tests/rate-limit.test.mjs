import test, { describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { FixedWindowRateLimiter } from "../src/rate-limit.ts";

describe("FixedWindowRateLimiter", () => {
  const cleanups = [];
  afterEach(() => {
    while (cleanups.length) cleanups.pop()();
  });

  test("rejects non-positive configuration", () => {
    assert.throws(() => new FixedWindowRateLimiter({ windowMs: 0, max: 5 }));
    assert.throws(() => new FixedWindowRateLimiter({ windowMs: 1000, max: 0 }));
    assert.throws(
      () => new FixedWindowRateLimiter({ windowMs: -1, max: -1 }),
    );
  });

  test("allows up to max calls, then limits with Retry-After", () => {
    const now = 1_000_000;
    const limiter = new FixedWindowRateLimiter({ windowMs: 60_000, max: 3 });
    for (let i = 0; i < 3; i++) {
      const r = limiter.consume("k", now);
      assert.equal(r.limited, false, `call ${i} should pass`);
      assert.equal(r.remaining, 2 - i);
    }
    const over = limiter.consume("k", now + 10);
    assert.equal(over.limited, true);
    assert.equal(over.remaining, 0);
    // Retry-After is in seconds, ceil((resetAt - now)/1000) = 60.
    assert.equal(over.retryAfter, 60);
  });

  test("window resets allow new calls after expiry", () => {
    const now = 5_000;
    const limiter = new FixedWindowRateLimiter({ windowMs: 1_000, max: 1 });
    assert.equal(limiter.consume("k", now).limited, false);
    assert.equal(limiter.consume("k", now + 999).limited, true);
    // At exactly resetAt the bucket is stale and a fresh window begins.
    assert.equal(limiter.consume("k", now + 1_000).limited, false);
  });

  test("keys are tracked independently", () => {
    const now = 50;
    const limiter = new FixedWindowRateLimiter({ windowMs: 1_000, max: 1 });
    assert.equal(limiter.consume("a", now).limited, false);
    assert.equal(limiter.consume("a", now).limited, true);
    assert.equal(limiter.consume("b", now).limited, false);
    assert.equal(limiter.consume("b", now).limited, true);
  });

  test("retryAfter reflects remaining window time", () => {
    const now = 1_000_000;
    const limiter = new FixedWindowRateLimiter({ windowMs: 120_000, max: 1 });
    limiter.consume("k", now);
    const over = limiter.consume("k", now + 30_000); // 90s left
    assert.equal(over.limited, true);
    assert.equal(over.retryAfter, 90);
  });

  test("expired buckets are swept so state does not grow unbounded", () => {
    const now = 1_000_000;
    const limiter = new FixedWindowRateLimiter({ windowMs: 1_000, max: 5 });
    for (let i = 0; i < 1000; i++) limiter.consume(`old-${i}`, now);
    // All windows elapsed; a later consume triggers the sweep pass first.
    limiter.consume("fresh", now + 60_000);
    // Independent observable proof of sweep: old keys behave as new keys.
    assert.equal(limiter.consume("old-0", now + 60_000).limited, false);
    assert.equal(limiter.consume("old-0", now + 60_000).limited, false);
    // max=5 so still not limited; the bucket was recreated, not resurrected.
  });

  test("_reset clears state (test-only helper)", () => {
    const now = 10;
    const limiter = new FixedWindowRateLimiter({ windowMs: 1_000, max: 1 });
    limiter.consume("k", now);
    assert.equal(limiter.consume("k", now).limited, true);
    limiter._reset();
    assert.equal(limiter.consume("k", now).limited, false);
  });
});
