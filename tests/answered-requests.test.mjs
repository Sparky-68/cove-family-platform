import test from "node:test";
import assert from "node:assert/strict";
import { answeredRequests, rememberAnswered } from "../src/app/answered-requests.ts";

function store(initial) {
  const data = new Map(initial ? [["cove.answered-requests.v1", initial]] : []);
  globalThis.localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
}

test("remembers each answered request once and keeps only the latest", () => {
  store();
  rememberAnswered("$a");
  rememberAnswered("$a");
  rememberAnswered(undefined);
  assert.deepEqual(answeredRequests(), ["$a"]);
  for (let i = 0; i < 30; i++) rememberAnswered(`$${i}`);
  assert.equal(answeredRequests().length, 20);
  assert.equal(answeredRequests().at(-1), "$29");
});

test("damaged or missing storage means nothing is remembered", () => {
  store("{nope");
  assert.deepEqual(answeredRequests(), []);
  globalThis.localStorage = undefined;
  assert.deepEqual(answeredRequests(), []);
  rememberAnswered("$a");
});
