import test from "node:test";
import assert from "node:assert/strict";
import { isNativeVerificationSend } from "../src/app/api/matrix/verification.ts";

const roomSend = (eventType) =>
  `/_matrix/client/v3/rooms/!room:example.org/send/${eventType}/transaction`;
const jsonBody = (value) =>
  new TextEncoder().encode(JSON.stringify(value)).buffer;

test("allows the native in-room SAS request without allowing plaintext", () => {
  const path = roomSend("m.room.message");
  const verification = jsonBody({
    msgtype: "m.key.verification.request",
    from_device: "DEVICE_A",
    methods: ["m.sas.v1"],
  });
  assert.equal(isNativeVerificationSend(path, "PUT", verification), true);
  assert.equal(
    isNativeVerificationSend(
      path,
      "PUT",
      jsonBody({ msgtype: "m.text", body: "ordinary plaintext" }),
    ),
    false,
  );
  assert.equal(isNativeVerificationSend(path, "PUT", jsonBody({})), false);
  assert.equal(isNativeVerificationSend(path, "PUT", new ArrayBuffer(0)), false);
});

test("allows each native in-room verification event used by the SDK", () => {
  for (const eventType of [
    "m.key.verification.accept",
    "m.key.verification.cancel",
    "m.key.verification.done",
    "m.key.verification.key",
    "m.key.verification.mac",
    "m.key.verification.ready",
    "m.key.verification.start",
  ]) {
    assert.equal(
      isNativeVerificationSend(roomSend(eventType), "PUT", jsonBody({})),
      true,
      eventType,
    );
  }
});

test("does not broaden the exception to other methods or event types", () => {
  const path = roomSend("m.key.verification.start");
  assert.equal(isNativeVerificationSend(path, "POST", jsonBody({})), false);
  assert.equal(isNativeVerificationSend(roomSend("m.room.message"), "PUT", jsonBody({
    msgtype: "m.key.verification.ready",
  })), false);
  assert.equal(
    isNativeVerificationSend(
      "/_matrix/client/v3/rooms/!room:example.org/send/m.room.message",
      "PUT",
      jsonBody({ msgtype: "m.key.verification.request" }),
    ),
    false,
  );
  assert.equal(
    isNativeVerificationSend(
      "/_matrix/client/v3/sync",
      "PUT",
      jsonBody({ msgtype: "m.key.verification.request" }),
    ),
    false,
  );
});
