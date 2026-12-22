import test from "node:test";
import assert from "node:assert/strict";
import {
  PUSH_APP_ID,
  parseNotification,
  parseSubscription,
  pusherBody,
  pushkeyFor,
} from "../src/push-protocol.ts";

const keys = { p256dh: "B" + "a".repeat(86), auth: "b".repeat(22) };
const at = (endpoint) => ({ endpoint, keys });
const apple = at("https://web.push.apple.com/QGx-token");

test("accepts the real push services", () => {
  for (const url of [
    apple.endpoint,
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
  ])
    assert.equal(parseSubscription(at(url))?.endpoint, url);
});

test("refuses any other address, so the server can't be aimed at one", () => {
  for (const url of [
    "http://web.push.apple.com/x",
    "https://web.push.apple.com:8443/x",
    "https://push.apple.com.evil.test/x",
    "https://evilpush.apple.com.test/x",
    "https://user@fcm.googleapis.com/x",
    "https://192.168.1.47/x",
    "http://cove-synapse:8008/_synapse/admin",
    "not a url",
  ])
    assert.equal(parseSubscription(at(url)), null, url);
  assert.equal(parseSubscription(null), null);
  assert.equal(parseSubscription({ endpoint: apple.endpoint }), null);
  assert.equal(parseSubscription({ ...apple, keys: { ...keys, auth: "short" } }), null);
});

test("asks Synapse for event IDs only and replaces other accounts on the phone", () => {
  const body = pusherBody(apple, "http://cove-web:3000/_matrix/push/v1/notify");
  assert.equal(body.data.format, "event_id_only");
  assert.equal(body.append, false);
  assert.ok(body.pushkey.length <= 512);
});

const device = (subscription, pushkey = pushkeyFor(subscription.endpoint)) => ({
  app_id: PUSH_APP_ID,
  pushkey,
  data: { format: "event_id_only", ...subscription },
});

test("reads a notification", () => {
  const { unread, targets } = parseNotification({
    notification: { event_id: "$1", counts: { unread: 3 }, devices: [device(apple)] },
  });
  assert.equal(unread, 3);
  assert.deepEqual(targets, [{ pushkey: pushkeyFor(apple.endpoint), subscription: apple }]);
});

test("ignores badge-only updates and rejects mismatched devices", () => {
  assert.deepEqual(
    parseNotification({ notification: { counts: { unread: 0 }, devices: [device(apple)] } }).targets,
    [],
  );
  const [bad] = parseNotification({
    notification: { event_id: "$1", devices: [device(apple, "other")] },
  }).targets;
  assert.equal(bad.subscription, null);
  assert.deepEqual(parseNotification(null).targets, []);
});
