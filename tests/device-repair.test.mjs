import test from "node:test";
import assert from "node:assert/strict";
import { canonicalJson, deviceKeys } from "../src/app/device-repair.ts";

test("canonical JSON sorts keys and adds no spaces", () => {
  assert.equal(canonicalJson({ b: ["x", "y"], a: { d: "1", c: "é" } }), '{"a":{"c":"é","d":"1"},"b":["x","y"]}');
});
test("device keys have the shape Matrix signs", () => {
  assert.equal(
    canonicalJson(deviceKeys("@a:x", "D", "ed", "cu")),
    '{"algorithms":["m.olm.v1.curve25519-aes-sha2","m.megolm.v1.aes-sha2"],"device_id":"D","keys":{"curve25519:D":"cu","ed25519:D":"ed"},"user_id":"@a:x"}',
  );
});
