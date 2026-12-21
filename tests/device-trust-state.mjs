import assert from "node:assert/strict";
import { getDeviceTrustState } from "../src/app/device-trust.ts";

assert.equal(getDeviceTrustState([false], [], true), "red", "an unverified device requires verification");
assert.equal(
  getDeviceTrustState([false], [{ incomingPending: true, active: false }], true),
  "amber",
  "an incoming request requires action",
);
assert.equal(
  getDeviceTrustState([false], [{ incomingPending: false, active: true }], true),
  "amber",
  "an active SAS verification requires action",
);
assert.equal(getDeviceTrustState([true, true], [], true), "green", "all known devices must be verified");
assert.equal(getDeviceTrustState([true, null], [], true), "grey", "unknown device trust must not show green");
assert.equal(getDeviceTrustState([true], [], false), "grey", "incomplete status must not show green");
assert.equal(getDeviceTrustState([], [], true), "grey", "an empty device list is not proof of verification");
assert.equal(
  getDeviceTrustState([false], [], true),
  "red",
  "rejected or cancelled requests leave unverified devices red",
);
assert.equal(
  getDeviceTrustState([true], [], true),
  "green",
  "a cancelled request returns to the actual device trust state",
);

console.log("device trust state transitions passed");
