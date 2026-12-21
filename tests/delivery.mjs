import next from "next";
import https from "node:https";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import bin from "@sparticuz/chromium";
import assert from "node:assert/strict";
process.env.COVE_ORIGIN = "https://127.0.0.1:9847";
process.env.SYNAPSE_URL = "http://127.0.0.1:8008";
const app = next({ dev: false });
await app.prepare();
const server = https.createServer(
  {
    key: readFileSync(process.env.TESTDIR + "/key.pem"),
    cert: readFileSync(process.env.TESTDIR + "/cert.pem"),
  },
  app.getRequestHandler(),
);
await new Promise((r) => server.listen(9847, "127.0.0.1", r));
const browser = await chromium.launch({
  executablePath: await bin.executablePath(),
});
try {
  async function sign(name) {
    const p = await browser.newPage({ ignoreHTTPSErrors: true });
    p.setDefaultTimeout(14000);
    p.on("pageerror", (e) => console.error(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400)
        console.log(
          r.status(),
          new URL(r.url()).pathname.split("/").slice(0, 7).join("/"),
        );
    });
    await p.goto(process.env.COVE_ORIGIN, { waitUntil: "networkidle" });
    await p.getByPlaceholder("Username").fill(name);
    await p.getByPlaceholder("Password").fill(process.env.TEST_PASS);
    await p.getByText("Sign in", { exact: true }).click();
    await p.getByText("Connected", { exact: true }).waitFor();
    const session = (await p.context().cookies()).find(
      (c) => c.name === "__Host-cove",
    );
    assert(
      session?.secure && session.httpOnly && session.sameSite === "Strict",
    );
    return p;
  }
  const a = await sign("alice"),
    b = await sign("bob"),
    c = await sign("carol");
  console.log("Signed in, cookie flags verified");
  await a.getByLabel("New message", { exact: true }).click();
  await a
    .getByPlaceholder("Family usernames, comma separated")
    .fill("bob,carol");
  await a.getByPlaceholder("Group name (optional)").fill("Family");
  await a.getByText("Start chat").click();
  await b.getByText("Accept invitation").click();
  await b.locator("footer input").waitFor();
  await c.getByText("Accept invitation").click();
  await c.locator("footer input").waitFor();
  await a.getByLabel("Conversation info", { exact: true }).click();
  await a.locator(".person").filter({ hasText: "@bob:" }).waitFor();
  await a.locator(".person").filter({ hasText: "@carol:" }).waitFor();
  await b.locator(".profile").click();
  await b.getByText("Privacy & devices").click();
  const fingerprint = (
    await b.getByRole("dialog").locator("p").last().innerText()
  )
    .split("\n")
    .at(-1);
  assert(fingerprint.length > 40);
  await b.getByLabel("Close", { exact: true }).click();
  await a.getByText("Check member devices").click();
  a.once("dialog", (d) => d.accept(fingerprint));
  await a
    .locator("p")
    .filter({ hasText: "@bob:" })
    .locator("..")
    .getByText("Verify fingerprint")
    .click();
  await a.getByText("Verified", { exact: true }).waitFor();
  console.log("Local device comparison passed");
  await a.getByLabel("Close", { exact: true }).click();
  const text = "Sunshine " + Date.now();
  await a.locator("footer input").fill(text);
  const encrypted = a.waitForRequest((r) =>
    r.url().includes("/send/m.room.encrypted/"),
  );
  await a.getByLabel("Send", { exact: true }).click();
  const req = await encrypted;
  assert(!req.postData().includes(text));
  assert(JSON.parse(req.postData()).ciphertext);
  await b.locator(".thread").getByText(text, { exact: false }).waitFor();
  await c.locator(".thread").getByText(text, { exact: false }).waitFor();
  console.log("Encrypted group delivery passed");
  await c.context().setOffline(true);
  const lines = ["Meet at the shore", "Bring a towel"];
  for (const body of lines) {
    await a.locator("footer input").fill(body);
    await a.getByLabel("Send", { exact: true }).click();
    await b.locator(".thread").getByText(body, { exact: false }).waitFor();
  }
  await c.context().setOffline(false);
  await c
    .locator(".thread")
    .getByText(lines[1], { exact: false })
    .waitFor({ timeout: 30000 });
  const received = await c.locator(".thread .text").allTextContents();
  assert.equal(received.length, 3);
  assert(received[1].includes(lines[0]) && received[2].includes(lines[1]));
  console.log("Reconnect and event order passed");
  await a.locator(".profile").click();
  await a.getByText("Sign out").click();
  await a.getByText("Sign in", { exact: true }).waitFor();
  assert(!(await a.context().cookies()).some((c) => c.name === "__Host-cove"));
  console.log("Logout passed");
  const replacement = await sign("alice");
  await replacement
    .locator(".thread")
    .getByText("Unable to decrypt on this device", { exact: false })
    .first()
    .waitFor();
  assert(!(await replacement.locator(".thread").innerText()).includes(text));
  console.log("Unavailable keys shown without plaintext fallback");
} catch (e) {
  console.error(String(e).slice(0, 500));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  await app.close();
}
