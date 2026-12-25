import test from "node:test";
import assert from "node:assert/strict";
import { mapLink, placeContent, placeFrom, roughly } from "../src/app/location.ts";

const geo = (geo_uri) => placeFrom({ msgtype: "m.location", geo_uri });

test("a place survives being sent and read back", () => {
  const sent = placeContent({ lat: 51.5007292, lon: -0.1246254, within: 12.3 });
  assert.equal(sent.geo_uri, "geo:51.50073,-0.12463;u=13");
  assert.deepEqual(placeFrom(sent), { lat: 51.50073, lon: -0.12463, within: 13 });
  assert.deepEqual(placeFrom(placeContent({ lat: 0.0000001, lon: -0.0000001 })), { lat: 0, lon: -0, within: undefined });
});
test("reads pins from other Matrix apps", () => {
  assert.deepEqual(geo("geo:51.5,-0.12,30;crs=wgs84;u=35"), { lat: 51.5, lon: -0.12, within: 35 });
});
test("refuses anything that isn't a real place", () => {
  for (const bad of ["", "geo:91,0", "geo:0,181", "geo:a,b", "https://example.org", "geo:1,2&q=x", "geo:1,2\n;u=3", "javascript:alert(1)"])
    assert.equal(geo(bad), null, bad);
  assert.equal(placeFrom({ msgtype: "m.text", geo_uri: "geo:1,2" }), null);
  assert.equal(placeFrom({ msgtype: "m.location" }), null);
});
test("opens the phone's own maps", () => {
  const at = { lat: 51.5, lon: -0.12 };
  assert.equal(new URL(mapLink(at, "iPhone")).host, "maps.apple.com");
  assert.equal(new URL(mapLink(at, "Linux; Android 15")).searchParams.get("query"), "51.5,-0.12");
});
test("says how close it is in plain words", () => {
  assert.equal(roughly(3), "10 metres");
  assert.equal(roughly(41), "50 metres");
  assert.equal(roughly(2300), "3 km");
});
