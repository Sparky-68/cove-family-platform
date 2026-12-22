import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * Regression tests for the direct Matrix edge plaintext-send restriction in
 * deploy/edge.conf.
 *
 * These tests parse the real config file and emulate nginx location matching
 * for the matrix server block: regex locations are evaluated in file order and
 * the first match wins (regex beats prefix locations). The same patterns are
 * valid PCRE and JavaScript regular expressions; `location ~*` maps to the
 * `i` flag.
 *
 * nginx syntax itself is validated by deploy/validate-edge.sh (real
 * `nginx -t`), run in CI and in any environment that has an nginx binary.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const config = readFileSync(join(root, "deploy", "edge.conf"), "utf8");

// Strip comments, then collect the matrix server block's locations in order.
const code = config
  .split("\n")
  .map((line) => line.replace(/#.*$/, ""))
  .join("\n");
const matrixBlock = code.slice(code.indexOf("MATRIX_HOST"));

const regexLocations = [];
const prefixLocations = [];
for (const line of matrixBlock.split("\n")) {
  const regex = line.match(/location\s+~(\*?)\s+(\S+)\s+\{([^}]*)\}/);
  if (regex) {
    regexLocations.push({
      pattern: new RegExp(regex[2], regex[1] ? "i" : ""),
      body: regex[3].trim(),
    });
    continue;
  }
  const plain = line.match(/location\s+(=?\s*)?(\S+)\s+\{([^}]*)\}/);
  if (plain) prefixLocations.push({ prefix: plain[2], body: plain[3].trim() });
}

/** Emulate nginx location matching for a request path (no query string). */
function route(path) {
  for (const loc of regexLocations)
    if (loc.pattern.test(path)) return loc.body;
  const prefixes = [...prefixLocations].sort((a, b) =>
    b.prefix.length - a.prefix.length,
  );
  for (const loc of prefixes)
    if (path.startsWith(loc.prefix)) return loc.body;
  return "";
}

const blocked = (path) => route(path).includes("return 403");
const proxied = (path) => route(path).includes("proxy_pass");

describe("deploy/edge.conf plaintext-send restriction", () => {
  test("the rule is a case-insensitive regex location returning 403", () => {
    const rule = regexLocations.find((l) =>
      l.pattern.source.includes("m\\.room\\.message"),
    );
    assert.ok(rule, "m.room.message rule must exist in the matrix server block");
    assert.equal(rule.body, "return 403;");
    assert.ok(rule.pattern.flags.includes("i"), "must be location ~* (i flag)");
  });

  test("blocks PUT sends with a transaction ID across all API prefixes", () => {
    for (const prefix of ["v3", "r0", "unstable", "v1", "api/v1", "v99"]) {
      assert.equal(
        blocked(`/_matrix/client/${prefix}/rooms/!room:example.org/send/m.room.message/tx1`),
        true,
        prefix,
      );
    }
  });

  test("blocks POST sends without a transaction ID (register_txn_path shape)", () => {
    for (const prefix of ["v3", "r0", "unstable", "api/v1"]) {
      assert.equal(
        blocked(`/_matrix/client/${prefix}/rooms/!room/send/m.room.message`),
        true,
        prefix,
      );
    }
  });

  test("blocks empty-transaction, case-variant and encoded-slash disguises", () => {
    for (const path of [
      "/_matrix/client/v3/rooms/!room/send/m.room.message/",
      "/_matrix/client/v3/rooms/!room/send/M.Room.Message/tx",
      "/_matrix/client/v3/rooms/!room/send/m.room.message%2Ftx",
      "/_matrix/client/v3/rooms/!room/send/m.room.message%2f",
      "/_matrix/client/v3/rooms/%21room%3Aexample.org/send/m.room.message/tx",
    ]) {
      assert.equal(blocked(path), true, path);
    }
  });

  test("does not block encrypted sends, verification traffic or room reads", () => {
    for (const path of [
      "/_matrix/client/v3/rooms/!room/send/m.room.encrypted/tx",
      "/_matrix/client/v3/rooms/!room/send/m.key.verification.ready/tx",
      "/_matrix/client/v3/rooms/!room/send/m.key.verification.request/tx",
      "/_matrix/client/v3/rooms/!room/send/m.room.message.v2/tx",
      "/_matrix/client/v3/rooms/!room/messages",
      "/_matrix/client/v3/rooms/!room/state/m.room.encryption",
      "/_matrix/client/v3/sync",
      "/_matrix/client/v3/sendToDevice/m.room.encrypted/tx",
      "/_matrix/client/v3/keys/query",
    ]) {
      assert.equal(blocked(path), false, path);
      assert.equal(proxied(path), true, path);
    }
  });

  test("documents the state-event residual explicitly (accepted scope)", () => {
    // PUT /rooms/{id}/state/m.room.message/{stateKey} is a state event, not a
    // message send; it is out of scope for this rule and documented in
    // SECURITY.md as an accepted residual of the direct-edge restriction.
    assert.equal(
      blocked("/_matrix/client/v3/rooms/!room/state/m.room.message/topic"),
      false,
    );
  });

  test("keeps the login limiter and fall-through proxy intact", () => {
    assert.ok(route("/_matrix/client/v3/login").includes("limit_req"));
    assert.ok(proxied("/_matrix/client/v3/rooms/!room/messages"));
  });

  test("nobody outside can register pushers or call the push gateway", () => {
    for (const path of [
      "/_matrix/client/v3/pushers/set",
      "/_matrix/client/v3/pushers",
      "/_matrix/client/api/v1/pushers/set",
    ])
      assert.equal(blocked(path), true, path);
    const webBlock = code.slice(0, code.indexOf("server_name MATRIX_HOST"));
    const rule = webBlock.match(/location ~\* (\S+) \{ return 404; \}/);
    const pattern = new RegExp(rule[1], "i");
    assert.ok(pattern.test("/_matrix/push/v1/notify"));
    assert.ok(!pattern.test("/api/push"));
    assert.ok(!pattern.test("/api/matrix/_matrix/client/v3/pushrules/"));
  });
});
