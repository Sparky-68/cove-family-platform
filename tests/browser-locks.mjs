import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const lockModuleUrl = "/crypto-store-lock.mjs";
const lockModule = await readFile(new URL("../src/app/crypto-store-lock.mjs", import.meta.url), "utf8");

const server = http.createServer((req, res) => {
  if (req.url === lockModuleUrl) {
    res.writeHead(200, { "content-type": "text/javascript" });
    res.end(lockModule);
    return;
  }
  res.writeHead(200, { "content-type": "text/html" });
  res.end("<!doctype html><title>COVE lock test</title>");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const executablePath = process.env.COVE_BROWSER_PATH;
if (!executablePath) throw new Error("Set COVE_BROWSER_PATH to your Chromium-based browser executable.");
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const context = await browser.newContext();
  const first = await context.newPage();
  const second = await context.newPage();
  await Promise.all([first.goto(origin), second.goto(origin)]);
  const lockName = await first.evaluate(async (moduleUrl) => {
    const lock = await import(moduleUrl);
    return lock.legacyCryptoStoreLockName(location.origin);
  }, lockModuleUrl);
  assert.equal(
    lockName,
    `cove-matrix-crypto:${origin}:legacy`,
    "the shared legacy store lock must depend on origin, not account",
  );
  const secondAccountLockName = await second.evaluate(async (moduleUrl) => {
    const lock = await import(moduleUrl);
    return lock.legacyCryptoStoreLockName(location.origin);
  }, lockModuleUrl);
  assert.equal(
    lockName,
    secondAccountLockName,
    "different accounts on one origin use the same legacy lock name",
  );

  await first.evaluate(async (moduleUrl) => {
    const lock = await import(moduleUrl);
    window["__coveRelease"] = await lock.acquireLegacyCryptoStoreLock(location.origin);
  }, lockModuleUrl);

  const competing = await second.evaluate(async (moduleUrl) => {
    const lock = await import(moduleUrl);
    try {
      await lock.acquireLegacyCryptoStoreLock(location.origin);
      return "acquired";
    } catch {
      return "blocked";
    }
  }, lockModuleUrl);
  assert.equal(competing, "blocked", "a second account/tab cannot acquire the shared legacy lock");

  // Match the app's failed-startup cleanup path: release even if stopClient or
  // the best-effort server logout cannot complete.
  await first.evaluate(async (moduleUrl) => {
    try {
      throw new Error("simulated crypto startup failure");
    } catch {
      window["__coveRelease"]();
    }
  }, lockModuleUrl);
  await second.evaluate(async (moduleUrl) => {
    const lock = await import(moduleUrl);
    window["__coveRelease"] = await lock.acquireLegacyCryptoStoreLock(location.origin);
  }, lockModuleUrl);

  await second.close(); // Closing the new lock owner releases the lock.
  const afterClose = await first.evaluate(async (moduleUrl) => {
    const lock = await import(moduleUrl);
    const release = await lock.acquireLegacyCryptoStoreLock(location.origin);
    release();
    return true;
  }, lockModuleUrl);
  assert.equal(afterClose, true, "lock must become available after its owner tab closes");

  const secondScopedPage = await context.newPage();
  await secondScopedPage.goto(origin);
  const scopedPrefixA = "cove-rust-crypto:test-device-a";
  const scopedPrefixB = "cove-rust-crypto:test-device-b";
  const scopedNameA = await first.evaluate(async ({ moduleUrl, prefix }) => {
    const lock = await import(moduleUrl);
    window["__coveRelease"] = await lock.acquireScopedCryptoStoreLock(prefix, location.origin);
    return lock.scopedCryptoStoreLockName(location.origin, prefix);
  }, { moduleUrl: lockModuleUrl, prefix: scopedPrefixA });
  const scopedNameB = await secondScopedPage.evaluate(async ({ moduleUrl, prefix }) => {
    const lock = await import(moduleUrl);
    window["__coveRelease"] = await lock.acquireScopedCryptoStoreLock(prefix, location.origin);
    return lock.scopedCryptoStoreLockName(location.origin, prefix);
  }, { moduleUrl: lockModuleUrl, prefix: scopedPrefixB });
  assert.notEqual(scopedNameA, scopedNameB, "different scoped devices use independent locks");
  const sameScopedStoreBlocked = await secondScopedPage.evaluate(async ({ moduleUrl, prefix }) => {
    const lock = await import(moduleUrl);
    try {
      await lock.acquireScopedCryptoStoreLock(prefix, location.origin);
      return false;
    } catch {
      return true;
    }
  }, { moduleUrl: lockModuleUrl, prefix: scopedPrefixA });
  assert.equal(sameScopedStoreBlocked, true, "clients for one scoped store cannot run concurrently");

  await first.close();
  const sameScopedStoreAfterClose = await secondScopedPage.evaluate(async ({ moduleUrl, prefix }) => {
    const lock = await import(moduleUrl);
    const release = await lock.acquireScopedCryptoStoreLock(prefix, location.origin);
    release();
    return true;
  }, { moduleUrl: lockModuleUrl, prefix: scopedPrefixA });
  assert.equal(sameScopedStoreAfterClose, true);
  await secondScopedPage.evaluate(() => window["__coveRelease"]());

  const probeDatabase = `cove-isolated-test-${randomUUID()}`;
  await secondScopedPage.evaluate((name) => new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("probe");
    request.onsuccess = () => {
      request.result.close();
      resolve(true);
    };
    request.onerror = () => reject(request.error);
  }), probeDatabase);
  const namesInOwner = await secondScopedPage.evaluate(async () =>
    (await indexedDB.databases()).map((database) => database.name),
  );
  assert.ok(namesInOwner.includes(probeDatabase), "disposable test database is visible in its owner context");
  const isolatedContext = await browser.newContext();
  try {
    const isolatedPage = await isolatedContext.newPage();
    await isolatedPage.goto(origin);
    const isolatedBaseline = await isolatedPage.evaluate(async () => ({
      localStorageKeys: Object.keys(localStorage),
      databases: (await indexedDB.databases()).map((database) => database.name),
      serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
    }));
    assert.deepEqual(isolatedBaseline, {
      localStorageKeys: [],
      databases: [],
      serviceWorkers: 0,
    }, "a separate disposable browser context has isolated storage");
  } finally {
    await isolatedContext.close();
  }

  const bindingPage = await context.newPage();
  await bindingPage.goto(origin);
  const sameAccountBindingBlocked = await bindingPage.evaluate(async (moduleUrl) => {
    const lock = await import(moduleUrl);
    window["__coveRelease"] = await lock.acquireDeviceBindingLock("@cove-test1:matrix.familychat.uk", location.origin);
    try {
      await lock.acquireDeviceBindingLock("@cove-test1:matrix.familychat.uk", location.origin);
      return false;
    } catch {
      return true;
    }
  }, lockModuleUrl);
  assert.equal(sameAccountBindingBlocked, true, "same-account enrollment is serialized");
  await bindingPage.evaluate(() => window["__coveRelease"]());

  const messenger = await readFile(new URL("../src/app/messenger.ts", import.meta.url), "utf8");
  assert.ok(
    messenger.indexOf("acquireLegacyCryptoStoreLock(location.origin)") <
      messenger.indexOf('fetch("/api/session"'),
    "lock acquisition must happen before the Matrix session request",
  );
  assert.ok(
    messenger.indexOf('fetch("/api/session"') < messenger.indexOf("await c.initRustCrypto()"),
    "lock acquisition must precede crypto initialisation",
  );
  assert.match(messenger, /c\?\.stopClient\(\);[\s\S]*?releaseDeviceLock\?\.\(\);/);
  const inbox = await readFile(new URL("../src/app/inbox.tsx", import.meta.url), "utf8");
  const stopPosition = inbox.indexOf("session?.client.stopClient();");
  const logoutPosition = inbox.indexOf('await fetch("/api/session",', stopPosition);
  const releasePosition = inbox.indexOf("session?.release();", logoutPosition);
  assert.ok(stopPosition >= 0 && stopPosition < logoutPosition && logoutPosition < releasePosition);

  console.log("Legacy Web Lock exclusivity, close recovery, and failed-startup release checks passed (Chromium only).");
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
