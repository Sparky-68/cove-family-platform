import next from "next";
import http from "node:http";
import { chromium } from "playwright-core";
import bin from "@sparticuz/chromium";
import assert from "node:assert/strict";
const app = next({ dev: false });
await app.prepare();
const server = http.createServer(app.getRequestHandler());
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({
  args: [],
  executablePath: await bin.executablePath(),
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.setDefaultTimeout(5000);
  p.on("pageerror", (e) => console.error(e.message));
  await p.goto("http://127.0.0.1:" + server.address().port, {
    waitUntil: "networkidle",
  });
  await p.screenshot({ path: "/tmp/home.png" });
  await p.getByText("Unread", { exact: true }).click();
  assert.equal(await p.locator(".row").count(), 2);
  await p.getByText("All", { exact: true }).click();
  await p.locator("footer input:not([hidden])").fill("Beach tomorrow");
  await p.getByLabel("Send", { exact: true }).click();
  await p
    .locator(".thread")
    .getByText("Beach tomorrow", { exact: false })
    .waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator(".row").first().click();
  await p.screenshot({ path: "/tmp/phone.png" });
  await p.getByLabel("Back", { exact: true }).click();
  await p.getByLabel("New message", { exact: true }).click();
  await p.locator(".person").first().click();
  await p.getByText("Start chat").click();
  await p.locator("footer").waitFor();
  console.log("Inbox smoke checks passed");
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  await app.close();
}
