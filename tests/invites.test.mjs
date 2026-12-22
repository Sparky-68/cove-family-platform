import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { isValidPassword, isValidToken, isValidUsername, normalizeUsername, suggestUsername } from "../src/app/api/invites/protocol.ts";
import { generateToken, hashToken, registrationMac } from "../src/app/api/invites/tokens.ts";

test("tokens are valid, unique and stored only as a digest", () => {
  const a = generateToken();
  assert.ok(isValidToken(a));
  assert.notEqual(a, generateToken());
  assert.match(hashToken(a), /^[0-9a-f]{64}$/);
});
test("username and password rules", () => {
  assert.ok(isValidUsername("nan.smith"));
  for (const bad of ["_x", "1234", "Bob", "a b", ""]) assert.ok(!isValidUsername(bad), bad);
  assert.ok(!isValidPassword("x".repeat(15)));
});
test("registration MAC matches Synapse's construction", () => {
  const expected = createHmac("sha1", "s").update("n\0u\0p\0notadmin").digest("hex");
  assert.equal(registrationMac("s", "n", "u", "p"), expected);
});
test("a phone-capitalised username becomes the one that was registered", () => {
  for (const typed of ["Tom", " tom ", "TOM"]) assert.equal(normalizeUsername(typed), "tom");
  assert.ok(isValidUsername(normalizeUsername("Tom ")));
});
test("verifying someone without a recovery key explains what to do", async () => {
  const { startErrorMessage } = await import("../src/app/verification-error.ts");
  const text = startErrorMessage(new Error("unknown userId @tom:matrix.example"), "@tom:matrix.example");
  assert.match(text, /^tom hasn't created a recovery key yet/);
  assert.equal(startErrorMessage(new Error("other"), "@tom:x"), "other");
});
test("a username is suggested from the person's name", () => {
  assert.equal(suggestUsername("Zoë Smith"), "zoe");
  assert.equal(suggestUsername("  Mary-Ann  "), "maryann");
  assert.equal(suggestUsername(""), "");
});
