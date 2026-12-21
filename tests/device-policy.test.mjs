import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { applyDeviceKeySharingPolicy } from "../src/app/device-policy.ts";

describe("applyDeviceKeySharingPolicy", () => {
  test("enables the global unverified-device blacklist", () => {
    const crypto = { globalBlacklistUnverifiedDevices: false };
    assert.equal(applyDeviceKeySharingPolicy(crypto), true);
    assert.equal(crypto.globalBlacklistUnverifiedDevices, true);
  });

  test("is idempotent and keeps the flag set", () => {
    const crypto = { globalBlacklistUnverifiedDevices: true };
    assert.equal(applyDeviceKeySharingPolicy(crypto), true);
    assert.equal(applyDeviceKeySharingPolicy(crypto), true);
    assert.equal(crypto.globalBlacklistUnverifiedDevices, true);
  });

  test("reports failure when the write does not take effect", () => {
    // A future SDK that silently drops the write must fail loudly.
    const crypto = {
      get globalBlacklistUnverifiedDevices() {
        return false;
      },
      set globalBlacklistUnverifiedDevices(_v) {
        /* drop */
      },
    };
    assert.equal(applyDeviceKeySharingPolicy(crypto), false);
  });

  test("touches nothing except the blacklist flag", () => {
    const crypto = {
      globalBlacklistUnverifiedDevices: false,
      otherSetting: "untouched",
    };
    applyDeviceKeySharingPolicy(crypto);
    assert.equal(crypto.otherSetting, "untouched");
  });
});
