import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  EventShieldColour,
  EventShieldReason,
} from "matrix-js-sdk/lib/crypto-api/index.js";
import {
  authenticityFromEncryptionInfo,
  authenticityLabel,
  authenticityTitle,
  AuthenticityBadge,
} from "../src/app/authenticity.ts";

describe("authenticityFromEncryptionInfo (mock EventEncryptionInfo)", () => {
  test("SDK enum values match the pinned constants (drift check)", () => {
    // If a future matrix-js-sdk changes these values the mapping in
    // src/app/authenticity.ts must be re-audited before use.
    assert.equal(EventShieldColour.NONE, 0);
    assert.equal(EventShieldColour.GREY, 1);
    assert.equal(EventShieldColour.RED, 2);
    assert.equal(EventShieldReason.UNKNOWN, 0);
    assert.equal(EventShieldReason.UNVERIFIED_IDENTITY, 1);
    assert.equal(EventShieldReason.UNSIGNED_DEVICE, 2);
    assert.equal(EventShieldReason.UNKNOWN_DEVICE, 3);
    assert.equal(EventShieldReason.AUTHENTICITY_NOT_GUARANTEED, 4);
    assert.equal(EventShieldReason.MISMATCHED_SENDER_KEY, 5);
    assert.equal(EventShieldReason.SENT_IN_CLEAR, 6);
    assert.equal(EventShieldReason.VERIFICATION_VIOLATION, 7);
    assert.equal(EventShieldReason.MISMATCHED_SENDER, 8);
  });

  test("clean events are verified; unverified users are unverified", () => {
    assert.equal(
      authenticityFromEncryptionInfo({
        shieldColour: EventShieldColour.NONE,
        shieldReason: null,
      }),
      "verified",
    );
    assert.equal(
      authenticityFromEncryptionInfo({
        shieldColour: EventShieldColour.GREY,
        shieldReason: EventShieldReason.UNVERIFIED_IDENTITY,
      }),
      "unverified",
    );
    assert.equal(
      authenticityFromEncryptionInfo({
        shieldColour: EventShieldColour.RED,
        shieldReason: EventShieldReason.UNVERIFIED_IDENTITY,
      }),
      "unverified",
    );
  });

  test("every other SDK reason code maps to unknown/unsigned", () => {
    const expected = {
      [EventShieldReason.UNKNOWN]: "unknown",
      [EventShieldReason.UNVERIFIED_IDENTITY]: "unverified",
      [EventShieldReason.UNSIGNED_DEVICE]: "unknown",
      [EventShieldReason.UNKNOWN_DEVICE]: "unknown",
      [EventShieldReason.AUTHENTICITY_NOT_GUARANTEED]: "unknown",
      [EventShieldReason.MISMATCHED_SENDER_KEY]: "unknown",
      [EventShieldReason.SENT_IN_CLEAR]: "unknown",
      [EventShieldReason.VERIFICATION_VIOLATION]: "unknown",
      [EventShieldReason.MISMATCHED_SENDER]: "unknown",
    };
    // Drift: the table must cover every value in the SDK enum. (Numeric enums
    // map names to values and values to names, so keep numbers only.)
    assert.deepEqual(
      new Set(
        Object.values(EventShieldReason).filter((v) => typeof v === "number"),
      ),
      new Set(Object.keys(expected).map(Number)),
    );
    for (const [reason, state] of Object.entries(expected)) {
      for (const shieldColour of [EventShieldColour.GREY, EventShieldColour.RED]) {
        assert.equal(
          authenticityFromEncryptionInfo({
            shieldColour,
            shieldReason: Number(reason),
          }),
          state,
          `reason ${reason}`,
        );
      }
    }
  });

  test("fails closed: no info or inconsistent info is never verified", () => {
    assert.equal(authenticityFromEncryptionInfo(null), "unknown");
    assert.equal(authenticityFromEncryptionInfo(undefined), "unknown");
    assert.equal(
      authenticityFromEncryptionInfo({
        shieldColour: EventShieldColour.NONE,
        shieldReason: EventShieldReason.UNKNOWN_DEVICE,
      }),
      "unknown",
    );
    assert.equal(
      authenticityFromEncryptionInfo({ shieldColour: 99, shieldReason: null }),
      "unknown",
    );
    assert.equal(
      authenticityFromEncryptionInfo({ shieldColour: EventShieldColour.RED }),
      "unknown",
    );
  });

  test("labels and titles exist for all three visible states", () => {
    for (const state of ["verified", "unverified", "unknown"]) {
      assert.equal(typeof authenticityLabel(state), "string");
      assert.ok(authenticityLabel(state).length > 0);
      assert.ok(authenticityTitle(state).length > 0);
    }
    assert.equal(authenticityLabel("unknown"), "Unknown/unsigned");
  });
});

describe("AuthenticityBadge (rendered markup)", () => {
  test("renders a visible label and state class for each state", () => {
    for (const state of ["verified", "unverified", "unknown"]) {
      const html = renderToStaticMarkup(
        createElement(AuthenticityBadge, { state }),
      );
      assert.ok(html.includes(authenticityLabel(state)), state);
      assert.ok(html.includes(`class="authenticity ${state}"`), state);
      assert.ok(html.includes(`data-authenticity="${state}"`), state);
    }
  });

  test("shows the three distinct states distinctly", () => {
    const html = ["verified", "unverified", "unknown"].map((state) =>
      renderToStaticMarkup(createElement(AuthenticityBadge, { state })),
    );
    assert.equal(new Set(html).size, 3);
  });
});
