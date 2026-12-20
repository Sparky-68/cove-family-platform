import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';

const source = fs.readFileSync('src/db/lifecycle.ts', 'utf8')
  .replace('import type { Pool } from "pg";', '')
  .replace('import { lifecyclePool } from "@/db";', 'const lifecyclePool = mockPool;')
  .replace('export const lifecycleStore', 'const lifecycleStore');
const calls = [];
let state = 'active';
const mockPool = {
  async query(sql, params) {
    calls.push({ sql, params });
    if (sql.includes('SELECT status')) return state === 'unknown' || state === 'mismatch' ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ status: state }] };
    if (sql.includes('SELECT EXISTS')) return { rows: [{ bound: state === 'mismatch' }] };
    return { rows: [] };
  },
};
const js = ts.transpile(source + '\nthis.lifecycleStore = lifecycleStore;', { module: ts.ModuleKind.CommonJS });
const sandbox = { mockPool, exports: {} };
vm.runInNewContext(js, sandbox);
const store = sandbox.lifecycleStore;

assert.equal(await store.checkDevice('@alex:matrix.test', 'COVE_A'), 'active');
assert.equal(JSON.stringify(calls[0].params), JSON.stringify(['@alex:matrix.test', 'COVE_A']));
assert.match(calls[0].sql, /matrix_user_id = \$1 AND matrix_device_id = \$2/);
state = 'revoked';
assert.equal(await store.checkDevice('@alex:matrix.test', 'COVE_A'), 'revoked');
state = 'unknown';
assert.equal(await store.checkDevice('@alex:matrix.test', 'COVE_A'), 'unknown');
assert.equal(calls.at(-1).params[0], 'COVE_A');
state = 'mismatch';
assert.equal(await store.checkDevice('@alex:matrix.test', 'COVE_A'), 'mismatch');
await store.recordDecision('@alex:matrix.test', 'COVE_A', 'login_allowed');
assert.match(calls.at(-1).sql, /append_device_event/);
assert.equal(JSON.stringify(calls.at(-1).params), JSON.stringify(['@alex:matrix.test', 'COVE_A', 'login_allowed']));
console.log('lifecycle store checks passed');
