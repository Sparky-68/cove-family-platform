import test, { describe } from "node:test";
import assert from "node:assert/strict";
import {
  deleteOwnDevice,
  isCurrentDevice,
  passwordAuth,
} from "../src/app/device-revocation.ts";

function fakeClient(overrides = {}) {
  const calls = [];
  return {
    calls,
    getDeviceId: () => "COVE_CURRENT",
    getUserId: () => "@alice:example.org",
    deleteDevice: async (deviceId, auth) => {
      calls.push({ deviceId, auth });
      return {};
    },
    ...overrides,
  };
}

describe("passwordAuth", () => {
  test("builds the spec-shaped m.login.password auth dict", () => {
    assert.deepEqual(passwordAuth("@alice:example.org", "pw"), {
      type: "m.login.password",
      identifier: { type: "m.id.user", user: "@alice:example.org" },
      password: "pw",
    });
  });
});

describe("deleteOwnDevice (mock client)", () => {
  test("deletes another own device with password UIA", async () => {
    const client = fakeClient();
    await deleteOwnDevice(client, "COVE_OTHER", "hunter2");
    assert.equal(client.calls.length, 1);
    assert.equal(client.calls[0].deviceId, "COVE_OTHER");
    assert.deepEqual(client.calls[0].auth, passwordAuth("@alice:example.org", "hunter2"));
  });

  test("refuses to delete the current device (that is logout)", async () => {
    const client = fakeClient();
    await assert.rejects(
      deleteOwnDevice(client, "COVE_CURRENT", "pw"),
      /sign out instead/,
    );
    assert.equal(client.calls.length, 0);
  });

  test("requires a password before any call", async () => {
    const client = fakeClient();
    await assert.rejects(deleteOwnDevice(client, "COVE_OTHER", ""), /password/i);
    assert.equal(client.calls.length, 0);
  });

  test("maps a failed UIA password check to a clear message", async () => {
    const client = fakeClient({
      deleteDevice: async () => {
        throw Object.assign(new Error("403"), { errcode: "M_FORBIDDEN" });
      },
    });
    await assert.rejects(
      deleteOwnDevice(client, "COVE_OTHER", "wrong"),
      /Password check failed\. The device was not removed\./,
    );
  });

  test("never claims success on generic failure", async () => {
    const client = fakeClient({
      deleteDevice: async () => {
        throw new Error("network down");
      },
    });
    await assert.rejects(
      deleteOwnDevice(client, "COVE_OTHER", "pw"),
      /Could not remove the device\. Nothing was changed\./,
    );
  });

  test("rejects an empty device id and an unknown user", async () => {
    const client = fakeClient();
    await assert.rejects(deleteOwnDevice(client, "", "pw"), /No device selected/);
    const noUser = fakeClient({ getUserId: () => null });
    await assert.rejects(deleteOwnDevice(noUser, "COVE_OTHER", "pw"), /user/);
    assert.equal(client.calls.length, 0);
    assert.equal(noUser.calls.length, 0);
  });

  test("isCurrentDevice compares against the signed-in device", () => {
    const client = fakeClient();
    assert.equal(isCurrentDevice(client, "COVE_CURRENT"), true);
    assert.equal(isCurrentDevice(client, "COVE_OTHER"), false);
  });
});
