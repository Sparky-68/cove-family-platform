/**
 * In-memory fixed-window rate limiter.
 *
 * This is defense-in-depth on top of Synapse's own `/login` throttling. It is
 * deliberately dependency-free so it can be unit-tested without the Next.js
 * runtime, and deliberately in-memory so it requires no database or external
 * store.
 *
 * SECURITY LIMITATION: an in-memory limiter is per-process. Behind multiple
 * load-balanced web instances the counters are not shared, so an attacker
 * spreads attempts across instances. For a single-instance family deployment
 * this is acceptable; a shared store (PostgreSQL/Redis) is required before
 * multi-instance scaling. It is NOT a substitute for MFA, passkeys or a
 * centralized session-revocation UI.
 */

export type RateLimitResult = {
  /** True when the caller has exhausted the window budget. */
  limited: boolean;
  /** Seconds until the window resets; 0 when not limited. */
  retryAfter: number;
  /** Remaining attempts in the current window. */
  remaining: number;
};

export interface RateLimiterOptions {
  /** Length of each window in milliseconds. */
  windowMs: number;
  /** Maximum consuming calls permitted per key per window. */
  max: number;
}

type Bucket = { count: number; resetAt: number };

export class FixedWindowRateLimiter {
  private buckets = new Map<string, Bucket>();
  private readonly opts: RateLimiterOptions;

  constructor(opts: RateLimiterOptions) {
    if (opts.windowMs <= 0 || opts.max <= 0) {
      throw new Error("RateLimiter requires positive windowMs and max");
    }
    this.opts = opts;
  }

  /**
   * Record one attempt for `key` and report whether it is allowed.
   *
   * Expired buckets are lazily recycled (or swept) so memory stays bounded for
   * the small key spaces a family deployment produces.
   */
  consume(key: string, now: number = Date.now()): RateLimitResult {
    this.sweep(now);
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.opts.windowMs });
      return { limited: false, retryAfter: 0, remaining: this.opts.max - 1 };
    }
    if (existing.count >= this.opts.max) {
      return {
        limited: true,
        retryAfter: Math.ceil((existing.resetAt - now) / 1000),
        remaining: 0,
      };
    }
    existing.count += 1;
    return {
      limited: false,
      retryAfter: 0,
      remaining: this.opts.max - existing.count,
    };
  }

  /** Remove every bucket whose window has already elapsed. */
  private sweep(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }

  /** Test-only: drop all state. */
  _reset(): void {
    this.buckets.clear();
  }
}
