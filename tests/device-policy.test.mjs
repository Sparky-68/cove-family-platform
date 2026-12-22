import test from "node:test";
import assert from "node:assert/strict";
import { applyDeviceKeySharingPolicy } from "../src/app/device-policy.ts";

const make = (over = {}) => ({
  globalBlacklistUnverifiedDevices: false,
  modes: [],
  setDeviceIsolationMode(mode) {
    this.modes.push(mode);
  },
  ...over,
});

test("shares keys only with signed devices, and keeps the strict fallback on", () => {
  const crypto = make();
  const mode = { kind: 1 };
  assert.equal(applyDeviceKeySharingPolicy(crypto, mode), true);
  assert.deepEqual(crypto.modes, [mode]);
  assert.equal(crypto.globalBlacklistUnverifiedDevices, true);
});
test("reports failure when the fallback flag does not take effect", () => {
  const crypto = {
    get globalBlacklistUnverifiedDevices() {
      return false;
    },
    set globalBlacklistUnverifiedDevices(_v) {},
    setDeviceIsolationMode() {},
  };
  assert.equal(applyDeviceKeySharingPolicy(crypto, {}), false);
});
