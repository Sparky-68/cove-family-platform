import test from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createHash } from "node:crypto";
import { mediaPath, photoFrom, seal, unseal } from "../src/app/photo-crypto.ts";

const plain = new TextEncoder().encode("a family photo ".repeat(5000));
const url = "mxc://matrix.example.org/AbCdEfGhIjKlMnOpQrStUvWx";

test("a sealed photo opens again, and only its owner's message can open it", async () => {
  const { data, sealed } = await seal(plain.buffer);
  assert.ok(!Buffer.from(data).includes("family"));
  assert.deepEqual(new Uint8Array(await unseal(data, { ...sealed, url })), plain);
  const other = (await seal(plain.buffer)).sealed;
  assert.notEqual(other.key.k, sealed.key.k);
});
test("it is standard AES-256-CTR, checked with a separate implementation", async () => {
  const { data, sealed } = await seal(plain.buffer);
  const iv = Buffer.from(sealed.iv, "base64");
  assert.deepEqual([...iv.subarray(8)], [0, 0, 0, 0, 0, 0, 0, 0]);
  const d = createDecipheriv("aes-256-ctr", Buffer.from(sealed.key.k, "base64url"), iv);
  assert.deepEqual(Buffer.concat([d.update(Buffer.from(data)), d.final()]), Buffer.from(plain));
  assert.equal(
    sealed.hashes.sha256,
    createHash("sha256").update(Buffer.from(data)).digest("base64").replace(/=+$/, ""),
  );
});
test("a photo altered on the server is refused", async () => {
  const { data, sealed } = await seal(plain.buffer);
  new Uint8Array(data)[10] ^= 1;
  await assert.rejects(unseal(data, { ...sealed, url }));
});
test("only safe photo messages are shown", async () => {
  const { sealed } = await seal(plain.buffer);
  const good = { msgtype: "m.image", file: { ...sealed, url }, info: { mimetype: "image/jpeg", w: 40, h: 30 } };
  assert.equal(photoFrom(good).w, 40);
  assert.equal(photoFrom({ ...good, info: { mimetype: "image/jpeg" } }).w, 1);
  for (const bad of [
    { ...good, msgtype: "m.file" },
    { ...good, info: { mimetype: "image/svg+xml" } },
    { ...good, info: undefined },
    { ...good, file: undefined, url },
    { ...good, file: { ...sealed, url: "https://evil.test/x" } },
  ])
    assert.equal(photoFrom(bad), null);
});
test("a photo address can't reach anything else on the server", () => {
  assert.equal(mediaPath(url), "matrix.example.org/AbCdEfGhIjKlMnOpQrStUvWx");
  for (const bad of ["mxc://a/../b", "mxc://a/b/c", "mxc://a/b?x=1", "mxc://a/%2e%2e", "mxc:///b", "mxc://null"])
    assert.equal(mediaPath(bad), null, bad);
});
