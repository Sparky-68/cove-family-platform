import { chromium } from "playwright-core";
import bin from "@sparticuz/chromium";
import assert from "node:assert/strict";
import http from "node:http";

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end("<!doctype html><title>COVE lock test</title>");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: [], executablePath: await bin.executablePath() });
try {
  const first = await browser.newPage();
  const second = await browser.newPage();
  await Promise.all([first.goto(origin), second.goto(origin)]);
  const lockName = "cove-test-device-lock";

  const firstReady = await first.evaluate(async (name) => {
    let unlock;
    const held = new Promise((resolve) => { unlock = resolve; });
    (window as any).__unlock = unlock;
    (window as any).__lockTask = navigator.locks.request(
      name, { mode: "exclusive", ifAvailable: true },
      async (lock) => { if (!lock) return false; await held; return true; },
    );
    return await new Promise((resolve) => {
      navigator.locks.request(name + "-probe", async () => resolve(true));
    });
  }, lockName);
  assert.equal(firstReady, true);

  const competing = await second.evaluate(async (name) =>
    navigator.locks.request(name, { mode: "exclusive", ifAvailable: true }, (lock) => !!lock),
  lockName);
  assert.equal(competing, false, "second tab must not acquire the active device lock");

  await first.close(); // Simulates tab/process termination; browser releases its lock.
  const afterClose = await second.evaluate(async (name) =>
    navigator.locks.request(name, { mode: "exclusive", ifAvailable: true }, (lock) => !!lock),
  lockName);
  assert.equal(afterClose, true, "lock must become available after tab closure");

  console.log("Browser Web Locks exclusivity and tab-close recovery passed (Chromium only).");
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
