import test from "node:test";
import assert from "node:assert/strict";
import {
  isNativeVerificationSend,
  isEncryptedRoomSend,
  isPermittedRoomSend,
  roomSendEventType,
} from "../src/app/api/matrix/verification.ts";

const roomSend = (eventType) =>
  `/_matrix/client/v3/rooms/!room:example.org/send/${eventType}/transaction`;
const jsonBody = (value) =>
  new TextEncoder().encode(JSON.stringify(value)).buffer;

// The exact m.key.verification.request content matrix-js-sdk 45.4.0 sends via
// requestVerificationDM (Ruma KeyVerificationRequestEventContent + msgtype).
const sdkVerificationRequest = () => ({
  msgtype: "m.key.verification.request",
  body:
    "@alice:example.org is requesting to verify your key, but your client " +
    "does not support in-chat key verification. You will need to use legacy " +
    "key verification to verify keys.",
  methods: ["m.sas.v1", "m.qr_code.scan.v1", "m.qr_code.show.v1", "m.reciprocate.v1"],
  from_device: "COVE_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  to: "@bob:example.org",
});

test("allows the native in-room SAS request without allowing plaintext", () => {
  const path = roomSend("m.room.message");
  const verification = jsonBody(sdkVerificationRequest());
  assert.equal(isNativeVerificationSend(path, "PUT", verification), true);
  assert.equal(isPermittedRoomSend(path, "PUT", verification), true);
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

test("accepts only the exact pinned-SDK verification request shape", () => {
  const path = roomSend("m.room.message");
  const good = sdkVerificationRequest();
  assert.equal(isNativeVerificationSend(path, "PUT", jsonBody(good)), true);

  const mutations = [
    { ...good, body: "hello, this is plaintext exfiltration" },
    { ...good, body: "not-a-user-id is requesting to verify your key, but your client does not support in-chat key verification. You will need to use legacy key verification to verify keys." },
    { ...good, body: good.body + " EXTRA TRAILING TEXT" },
    { ...good, to: "plaintext instead of a user id" },
    { ...good, from_device: "device with spaces" },
    { ...good, methods: [] },
    { ...good, methods: ["m.sas.v1", "m.evil.method"] },
    { ...good, methods: ["m.sas.v1", "m.sas.v1", "plain text"] },
    { ...good, formatted_body: "<b>smuggled html</b>" },
    { ...good, custom_key: "smuggled plaintext" },
    (({ msgtype, ...rest }) => rest)(good), // missing msgtype
    (({ body, ...rest }) => rest)(good), // missing body
    (({ to, ...rest }) => rest)(good), // missing to
    (({ from_device, ...rest }) => rest)(good), // missing from_device
    (({ methods, ...rest }) => rest)(good), // missing methods
  ];
  for (const body of mutations) {
    assert.equal(
      isNativeVerificationSend(path, "PUT", jsonBody(body)),
      false,
      JSON.stringify(body).slice(0, 80),
    );
    assert.equal(
      isPermittedRoomSend(path, "PUT", jsonBody(body)),
      false,
      JSON.stringify(body).slice(0, 80),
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

test("blocks every plaintext msgtype on m.room.message sends", () => {
  const path = roomSend("m.room.message");
  for (const body of [
    { msgtype: "m.text", body: "hello" },
    { msgtype: "m.notice", body: "hello" },
    { msgtype: "m.emote", body: "waves" },
    { msgtype: "m.file", body: "secret.pdf", url: "mxc://x" },
    { msgtype: "m.image", body: "photo", url: "mxc://x" },
    { msgtype: "m.key.verification.request", body: "hello", methods: [] }, // request + plaintext body
    {},
    "plain string body",
  ]) {
    assert.equal(
      isPermittedRoomSend(path, "PUT", jsonBody(body)),
      false,
      JSON.stringify(body).slice(0, 60),
    );
    assert.equal(
      isNativeVerificationSend(path, "PUT", jsonBody(body)),
      false,
      JSON.stringify(body).slice(0, 60),
    );
  }
});

test("blocks plaintext on non-message send event types", () => {
  for (const eventType of ["m.room.topic", "m.sticker", "com.evil.leak"]) {
    assert.equal(
      isPermittedRoomSend(roomSend(eventType), "PUT", jsonBody({})),
      false,
      eventType,
    );
  }
});

test("permits only the exact m.room.encrypted event type", () => {
  assert.equal(isEncryptedRoomSend(roomSend("m.room.encrypted")), true);
  assert.equal(isPermittedRoomSend(roomSend("m.room.encrypted"), "PUT"), true);
  for (const eventType of [
    "m.room.encrypted.v2",
    "m.room.encryptedevil",
    "M.Room.Encrypted",
    "m.room.encrypted%2f..%2fm.room.message",
  ]) {
    assert.equal(isEncryptedRoomSend(roomSend(eventType)), false, eventType);
    assert.equal(
      isPermittedRoomSend(roomSend(eventType), "PUT", jsonBody({})),
      false,
      eventType,
    );
  }
});

test("rejects path-traversal disguises of the encrypted-send skip", () => {
  // Raw .. and percent-dot segments must not smuggle a plaintext send past a
  // path that merely contains /send/m.room.encrypted/ as a substring.
  for (const path of [
    "/_matrix/client/v3/rooms/!room/send/m.room.encrypted/../m.room.message/tx",
    "/_matrix/client/v3/rooms/!room/send/m.room.encrypted/%2e%2e/m.room.message/tx",
    "/_matrix/client/v3/rooms/!room/send/m.room.encrypted/..%2fm.room.message/tx",
  ]) {
    assert.equal(isPermittedRoomSend(path, "PUT", jsonBody({})), false, path);
    assert.equal(isEncryptedRoomSend(path), false, path);
    assert.equal(roomSendEventType(path), null, path);
  }
});

test("rejects percent-encoded path separators anywhere in the proxied path", () => {
  // Without this, rooms/%21room%2Fsend%2Fm.room.message%2Ftx contains no
  // literal /send/ and would bypass the gate entirely before decoding
  // upstream into a plaintext send.
  for (const path of [
    "/_matrix/client/v3/rooms/%21room%2Fsend%2Fm.room.message%2Ftx",
    "/_matrix/client/v3/rooms/%21room%2Fsend%2Fm.room.message%2Ftx".replace(
      "%2F",
      "%2f",
    ),
    "/_matrix/client/v3/rooms/!room/send/m.room.encrypted/..%2fm.room.message/tx",
    "/_matrix/client/v3/rooms/%21room%5csend%5cm.room.message%5ctx",
    "/_matrix/client/v3/sync%2fnonsense",
  ]) {
    assert.equal(
      isPermittedRoomSend(path, "PUT", jsonBody({})),
      false,
      path,
    );
  }
});

test("does not treat sendToDevice as a room send", () => {
  const path = "/_matrix/client/v3/sendToDevice/m.room.encrypted/tx1";
  assert.equal(roomSendEventType(path), null);
  assert.equal(isPermittedRoomSend(path, "PUT", jsonBody({})), true);
});

test("/SEND/ case cannot dodge the plaintext-send gate", () => {
  const path = "/_matrix/client/v3/rooms/!room/SEND/m.room.message/tx";
  assert.equal(isPermittedRoomSend(path, "PUT", jsonBody({ msgtype: "m.text" })), false);
});

test("legit SDK traffic still passes the gate", () => {
  assert.equal(isPermittedRoomSend(roomSend("m.room.encrypted"), "PUT"), true);
  for (const eventType of [
    "m.key.verification.accept",
    "m.key.verification.cancel",
    "m.key.verification.done",
    "m.key.verification.key",
    "m.key.verification.mac",
    "m.key.verification.ready",
    "m.key.verification.start",
  ]) {
    assert.equal(isPermittedRoomSend(roomSend(eventType), "PUT", jsonBody({})), true, eventType);
  }
  assert.equal(
    isPermittedRoomSend(
      roomSend("m.room.message"),
      "PUT",
      jsonBody(sdkVerificationRequest()),
    ),
    true,
  );
  assert.equal(isPermittedRoomSend("/_matrix/client/v3/sync", "GET"), true);
  assert.equal(
    isPermittedRoomSend("/_matrix/client/v3/rooms/!room/messages", "GET"),
    true,
  );
});
