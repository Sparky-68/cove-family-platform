import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// deletions.ts imports browser code, so load only its pure rules.
const source = readFileSync(new URL("../src/app/deletions.ts", import.meta.url), "utf8")
  .replace(/^import .*$/gm, "");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: 99, target: 99 } });
const { isHidden, parseHidden } = await import(
  `data:text/javascript,${encodeURIComponent(outputText)}`
);

test("nothing is hidden until something is deleted, whatever the server returns", () => {
  for (const odd of [undefined, null, {}, { before: "soon", ids: "no" }, { before: null, ids: [1] }])
    assert.equal(isHidden(parseHidden(odd), "$a", 1), false);
});
test("a deleted chat hides what was there and shows what comes after", () => {
  const hidden = parseHidden({ before: 100, ids: ["$later"] });
  assert.equal(isHidden(hidden, "$old", 100), true);
  assert.equal(isHidden(hidden, "$new", 101), false);
  assert.equal(isHidden(hidden, "$later", 200), true);
});
