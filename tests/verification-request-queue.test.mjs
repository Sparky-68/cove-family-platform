import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { VerificationRequestQueue } from "../src/app/verification-request-queue.ts";

describe("VerificationRequestQueue", () => {
  test("buffers requests in arrival order", () => {
    const queue = new VerificationRequestQueue();
    const a = { id: "a" };
    const b = { id: "b" };
    queue.push(a);
    queue.push(b);
    assert.equal(queue.size, 2);
    assert.deepEqual(queue.drain(), [a, b]);
    assert.equal(queue.size, 0);
  });

  test("deduplicates by object identity", () => {
    const queue = new VerificationRequestQueue();
    const a = { id: "a" };
    queue.push(a);
    queue.push(a);
    queue.push(a);
    assert.equal(queue.size, 1);
    assert.deepEqual(queue.drain(), [a]);
  });

  test("distinct objects with equal shape are kept separately", () => {
    const queue = new VerificationRequestQueue();
    queue.push({ id: "a" });
    queue.push({ id: "a" });
    assert.equal(queue.size, 2);
  });

  test("an already-drained request is not re-buffered by a repeat push", () => {
    // The startup listener stays attached after the panel drains, so the
    // same request object may be pushed again; it must not resurface later.
    const queue = new VerificationRequestQueue();
    const a = { id: "a" };
    queue.push(a);
    assert.deepEqual(queue.drain(), [a]);
    queue.push(a);
    assert.equal(queue.size, 0);
    assert.deepEqual(queue.drain(), []);
  });

  test("drain on an empty queue returns an empty list", () => {
    const queue = new VerificationRequestQueue();
    assert.deepEqual(queue.drain(), []);
  });
});
