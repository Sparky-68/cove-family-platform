import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import vm from "node:vm";
import { randomUUID } from "node:crypto";

const routeSource = fs
  .readFileSync("src/app/api/session/route.ts", "utf8")
  .replace(/import \{ NextRequest, NextResponse \} from "next\/server";/, "")
  .replace(/import \{ canonicalMatrixUserId \} from "\.\.\/\.\.\/matrix-user-id";/, "")
  .replace(
    /import \{ allowed, cookie, error, server, serverName, readSession \} from "@\/gateway";/,
    "",
  )
  .replace(/import \{ lifecycleStore \} from "@\/db\/lifecycle";/, "")
  .replace("export const POST =", "const POST =");
const lifecycleModuleSource = fs.readFileSync("src/db/lifecycle.ts", "utf8");
const lifecyclePoolSource = fs.readFileSync("src/db/lifecycle-pool.ts", "utf8");
const databaseModuleSource = fs.readFileSync("src/db/index.ts", "utf8");
assert.match(
  lifecycleModuleSource,
  /from "@\/db\/lifecycle-pool"/,
  "session lifecycle store imports its isolated pool module",
);
assert.doesNotMatch(
  lifecycleModuleSource,
  /from "@\/db"(?:;|\/index")/,
  "session lifecycle store does not import the health database module",
);
assert.doesNotMatch(
  lifecyclePoolSource,
  /process\.env\.DATABASE_URL\b/,
  "lifecycle pool is configured independently from DATABASE_URL",
);
assert.match(databaseModuleSource, /if \(!databaseUrl\)/, "health DB still requires its URL");
const inboxSource = fs.readFileSync("src/app/inbox.tsx", "utf8");
assert.match(inboxSource, /placeholder="cove-test1"/, "login form accepts a simple username");
const calls = { synapse: [], lifecycle: [], cookies: [] };
let state = "active";
let failCheck = false;
let failAudit = false;
let synapseIdentity = {
  user_id: "@alex:matrix.test",
  device_id: "COVE_" + "A".repeat(32),
  access_token: "upstream-token",
};
const lifecycle = {
  async checkDevice(user, device) {
    calls.lifecycle.push(["check", user, device]);
    if (failCheck) throw new Error("lifecycle unavailable");
    return state;
  },
  async recordDecision(user, device, decision) {
    calls.lifecycle.push(["audit", user, device, decision]);
    if (failAudit) throw new Error("audit unavailable");
  },
  async recordUnknownDenial(user, device, requestId) {
    calls.lifecycle.push(["unknown-audit", user, device, requestId]);
    if (failAudit) throw new Error("audit unavailable");
  },
  async recordMismatchDenial(user, device, requestId) {
    calls.lifecycle.push(["mismatch-audit", user, device, requestId]);
    if (failAudit) throw new Error("audit unavailable");
  },
};
const fetchImpl = async (url, init) => {
  calls.synapse.push([url, init]);
  return { ok: true, status: 200, json: async () => synapseIdentity };
};
const sandbox = {
  URL,
  AbortSignal,
  lifecycleStore: lifecycle,
  fetch,
  allowed: () => true,
  cookie: "__Host-cove",
  server: "http://synapse:8008",
  serverName: "matrix.test",
  readSession: () => "upstream-token",
  canonicalMatrixUserId: (user, matrixServerName) =>
    typeof user === "string" && /^[a-z0-9._=-]{1,64}$/.test(user) &&
    typeof matrixServerName === "string" && /^[a-z0-9.-]{1,253}$/.test(matrixServerName)
      ? `@${user}:${matrixServerName}`
      : null,
  error: (status = 403) => ({
    status,
    cookies: { set: (...args) => calls.cookies.push(args) },
  }),
  NextResponse: {
    json: (body, options) => ({
      body,
      options,
      cookies: { set: (...args) => calls.cookies.push(args) },
    }),
  },
  exports: {},
  require: (name) => name === "node:crypto" ? { randomUUID } : {},
  console: { error: (...args) => calls.operational.push(args) },
};
calls.operational = [];
const js = ts.transpile(
  routeSource + "\nthis.createSessionPost = createSessionPost;",
  { module: ts.ModuleKind.CommonJS },
);
vm.runInNewContext(js, sandbox);
const post = sandbox.createSessionPost({
  lifecycle,
  fetchImpl,
  enforcementEnabled: true,
});
const validReq = () => ({
  headers: {
    get: (key) =>
      key === "content-type"
        ? "application/json"
        : key === "sec-fetch-site"
          ? "same-origin"
          : null,
  },
  json: async () => ({
    user: "alex",
    password: "pw",
    deviceId: "COVE_" + "A".repeat(32),
  }),
});
const reset = () => {
  calls.synapse.length = 0;
  calls.lifecycle.length = 0;
  calls.cookies.length = 0;
  calls.operational.length = 0;
  failCheck = false;
  failAudit = false;
  state = "active";
  synapseIdentity = {
    user_id: "@alex:matrix.test",
    device_id: "COVE_" + "A".repeat(32),
    access_token: "upstream-token",
  };
};

// Exercise the actual lifecycle-pool module with neither database URL set.
// Its module initialization must succeed without constructing a PostgreSQL pool.
const savedDatabaseUrl = process.env.DATABASE_URL;
const savedLifecycleUrl = process.env.COVE_LIFECYCLE_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.COVE_LIFECYCLE_DATABASE_URL;
try {
  const poolJs = ts.transpile(
    lifecyclePoolSource + "\nthis.lifecyclePool = lifecyclePool;",
    { module: ts.ModuleKind.CommonJS },
  );
  const poolSandbox = {
    process: { env: {} },
    globalThis: {},
    exports: {},
    require: (name) => name === "pg" ? { Pool: class { constructor() { throw new Error("unexpected pool creation"); } } } : {},
  };
  vm.runInNewContext(poolJs, poolSandbox);
  assert.equal(poolSandbox.lifecyclePool, null, "absent lifecycle URL leaves lifecycle store unavailable");

  const lifecycleRuntimeSource = lifecycleModuleSource
    .replace('import type { Pool } from "pg";', "")
    .replace(
      'import { lifecyclePool } from "@/db/lifecycle-pool";',
      "const lifecyclePool = null;",
    )
    .replace("export const lifecycleStore", "const lifecycleStore");
  const lifecycleRuntimeJs = ts.transpile(
    lifecycleRuntimeSource + "\nthis.lifecycleStore = lifecycleStore;",
    { module: ts.ModuleKind.CommonJS },
  );
  const lifecycleRuntimeSandbox = { exports: {} };
  vm.runInNewContext(lifecycleRuntimeJs, lifecycleRuntimeSandbox);
  assert.ok(lifecycleRuntimeSandbox.lifecycleStore, "lifecycle store module loads without DATABASE_URL");
} finally {
  if (savedDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = savedDatabaseUrl;
  if (savedLifecycleUrl === undefined) delete process.env.COVE_LIFECYCLE_DATABASE_URL;
  else process.env.COVE_LIFECYCLE_DATABASE_URL = savedLifecycleUrl;
}

reset();
const disabledPost = sandbox.createSessionPost({
  lifecycle: {
    checkDevice: async () => { throw new Error("must not be called when enforcement is disabled"); },
    recordDecision: async () => { throw new Error("must not be called when enforcement is disabled"); },
    recordUnknownDenial: async () => { throw new Error("must not be called when enforcement is disabled"); },
    recordMismatchDenial: async () => { throw new Error("must not be called when enforcement is disabled"); },
  },
  fetchImpl,
  enforcementEnabled: false,
});
assert.equal((await disabledPost(validReq())).body.user_id, "@alex:matrix.test");
assert.equal(calls.synapse.length, 1, "login reaches Synapse without invoking lifecycle DB when disabled");
assert.equal(calls.cookies.length, 1);

for (const deniedState of ["revoked", "unknown", "mismatch"]) {
  reset();
  state = deniedState;
  const response = await post(validReq());
  assert.equal(response.status, 403, `${deniedState} is denied`);
  assert.equal(
    calls.synapse.length,
    0,
    `${deniedState} is denied before Synapse`,
  );
  if (deniedState === "unknown" || deniedState === "mismatch") {
    assert.ok(calls.lifecycle.some((call) => call[0] === `${deniedState}-audit`));
  }
  assert.equal(
    calls.cookies.length,
    0,
    `${deniedState} sets no session cookie`,
  );
}
reset();
const successfulLogin = await post(validReq());
assert.equal(successfulLogin.body.user_id, "@alex:matrix.test");
assert.equal(calls.lifecycle[0][1], "@alex:matrix.test", "lifecycle sees the canonical ID");
assert.deepEqual(
  JSON.parse(calls.synapse[0][1].body).identifier,
  { type: "m.id.user", user: "@alex:matrix.test" },
  "Synapse receives the canonical ID built from configured server name",
);
assert.equal(calls.cookies.length, 1);

reset();
synapseIdentity = { ...synapseIdentity, user_id: "@cove-test1:matrix.test" };
const exampleLogin = await post({
  ...validReq(),
  json: async () => ({ ...await validReq().json(), user: "cove-test1" }),
});
assert.equal(exampleLogin.body.user_id, "@cove-test1:matrix.test");
assert.equal(calls.lifecycle[0][1], "@cove-test1:matrix.test");
assert.equal(
  JSON.parse(calls.synapse[0][1].body).identifier.user,
  "@cove-test1:matrix.test",
);

for (const invalidUser of [
  "@alex:matrix.test",
  "alex:matrix.test",
  "Alex",
  "alex/other",
  "",
]) {
  reset();
  const response = await post({
    ...validReq(),
    json: async () => ({ ...await validReq().json(), user: invalidUser }),
  });
  assert.equal(response.status, 400, `invalid username ${invalidUser} is rejected`);
  assert.equal(calls.synapse.length, 0, "invalid username is rejected before Synapse");
  assert.equal(calls.cookies.length, 0, "invalid username receives no session cookie");
}

reset();
const configuredServerName = sandbox.serverName;
sandbox.serverName = "invalid/server";
assert.equal((await post(validReq())).status, 400, "invalid configured Matrix server name is rejected");
assert.equal(calls.synapse.length, 0);
assert.equal(calls.cookies.length, 0);
sandbox.serverName = configuredServerName;

reset();
state = "revoked";
await post(validReq());
assert.ok(
  calls.lifecycle.some(
    (call) => call[0] === "audit" && call[3] === "login_denied_revoked",
  ),
);
reset();
failCheck = true;
assert.equal((await post(validReq())).status, 503);
assert.equal(calls.synapse.length, 0);
assert.equal(calls.cookies.length, 0);
assert.equal(calls.operational.length, 1);
assert.match(calls.operational[0][0], /lifecycle_database_failure/);
assert.doesNotMatch(calls.operational[0][0], /@alex|COVE_|upstream-token|password/);
reset();
failAudit = true;
assert.equal((await post(validReq())).status, 503);
assert.equal(calls.synapse.length, 0, "audit failure blocks Synapse login");
assert.equal(calls.cookies.length, 0);
assert.match(calls.operational[0][0], /lifecycle_audit_failure/);
assert.doesNotMatch(calls.operational[0][0], /@alex|COVE_|upstream-token|password/);
reset();
state = "active";
synapseIdentity = { ...synapseIdentity, user_id: "@other:matrix.test" };
assert.equal(
  (await post(validReq())).status,
  502,
  "Synapse identity mismatch rejected after active lifecycle check",
);
assert.equal(calls.cookies.length, 0);
assert.equal(
  calls.synapse.length,
  2,
  "unexpected Synapse identity receives best-effort logout",
);

const dbSource = fs.readFileSync("src/db/lifecycle.ts", "utf8");
assert.match(dbSource, /matrix_user_id = \$1 AND matrix_device_id = \$2/);
assert.match(dbSource, /\[userId, deviceId\]/);
assert.match(dbSource, /append_device_event/);
const storeSource = dbSource
  .replace('import type { Pool } from "pg";', "")
  .replace(
    'import { lifecyclePool } from "@/db/lifecycle-pool";',
    "const lifecyclePool = mockPool;",
  )
  .replace("export const lifecycleStore", "const lifecycleStore");
const sqlCalls = [];
const mockPool = {
  async query(sql, params) {
    sqlCalls.push({ sql, params });
    return { rowCount: 1, rows: [{ status: "active" }] };
  },
};
const storeJs = ts.transpile(
  storeSource + "\nthis.createLifecycleStore = createLifecycleStore;",
  { module: ts.ModuleKind.CommonJS },
);
const storeSandbox = { mockPool, exports: {} };
vm.runInNewContext(storeJs, storeSandbox);
const store = storeSandbox.createLifecycleStore(mockPool);
await store.checkDevice(
  "@alex': SELECT true;--:matrix.test",
  "COVE_' OR TRUE --",
);
assert.equal(
  JSON.stringify(sqlCalls[0].params),
  JSON.stringify(["@alex': SELECT true;--:matrix.test", "COVE_' OR TRUE --"]),
);
assert.match(sqlCalls[0].sql, /\$1/);
reset();
const unavailableLifecycle = storeSandbox.createLifecycleStore(null);
const enforcedPost = sandbox.createSessionPost({
  lifecycle: unavailableLifecycle,
  fetchImpl,
  enforcementEnabled: true,
});
assert.equal((await enforcedPost(validReq())).status, 503, "enabled lifecycle enforcement fails closed without its DB");
assert.equal(calls.synapse.length, 0, "unavailable lifecycle DB blocks Synapse login");
assert.equal(calls.cookies.length, 0, "unavailable lifecycle DB issues no session cookie");
await assert.rejects(
  unavailableLifecycle.checkDevice("@alex:matrix.test", "COVE_A"),
  /not configured/,
);
console.log("lifecycle session route checks passed");
