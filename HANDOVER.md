# COVE Development Handover

Last updated: 2026-12-21

## Project purpose

Build a private, family-only messaging platform that the owner can self-host on their own Umbrel infrastructure and administer through Portainer.

Core requirements:
- Family-only messaging and onboarding.
- End-to-end encryption using established, independently reviewed cryptographic implementations.
- No dependency on a third-party messaging server or hosted database.
- iPhone support with reliable Apple Push Notification service (APNs) delivery.
- Web access for family members without requiring everyone to install a VPN.
- Owner-controlled deployment, database, backups and recovery.
- Clear, reproducible Docker/Portainer deployment.

## Repository status

This GitHub repository is private and is the intended permanent project home.

**Current source baseline:** the Matrix application source from `cove-crypto-persistence-recovery-2026-12-20` at commit `8670e60d5373797d7e0c199f500b81f9dc26484c` is present on the current Arena branch. The earlier repository-status notes below are historical; use the source tree and the dated updates rather than assuming the starter-only state still applies.

## 2026-12-21 — SAS verification repair

- Replaced the fingerprint-only `setDeviceVerified` shortcut with Matrix SDK SAS request/verifier handling (`m.sas.v1`). The UI displays emoji or decimal SAS values and requires explicit match, mismatch, and cancellation actions.
- Added incoming verification-request handling and post-completion trust-status checks. Another user's identity verification uses a DM flow; group-chat other-user verification requires a DM rather than changing trust implicitly.
- Added five mock-based SAS state-machine tests. `npm run test:sas` and `npm run typecheck` passed; the production build passed with a temporary unreachable `DATABASE_URL`; lint has only the three pre-existing image warnings.
- **Runtime limitation:** no two-device Synapse SAS flow, cross-signing bootstrap, SSSS, or key-backup recovery was exercised. Those remain release blockers; a successful build or mock test is not runtime security evidence.

## 2026-12-21 — DM SAS transport investigation (live proof pending)

- **Static first failing stage for the two-account DM flow:** the COVE web gateway rejected every non-encrypted room send. The pinned SDK uses an initial `m.room.message` with `msgtype: m.key.verification.request`, followed by native `m.key.verification.*` events for ready/start/accept/MAC/done/cancel. Consequently, `requestVerificationDM` cannot deliver Device A's request to Device B through `/api/matrix`. This is a code-derived finding, not a claimed live reproduction.
- **Pinned SDK/WASM trace:** `RustSASVerifier.confirm()` sends every request returned by WASM `Sas.confirm()`, and the SDK outgoing-request processor supports `SignatureUploadRequest`. No additional `crossSignDevice` or manual trust call was added.
- **Correction implemented:** `src/app/api/matrix/verification.ts` strictly allowlists native verification sends; the Matrix route still rejects ordinary plaintext. An incoming DM request discovered through the device list now requires the panel's explicit Accept action. No cryptography, device identity, IndexedDB, cross-signing key, SSSS, or recovery state was changed.
- **Files changed in this pass:** `src/app/api/matrix/verification.ts`, `src/app/api/matrix/[...path]/route.ts`, `src/app/devices.tsx`, `tests/matrix-gateway.test.mjs`, `package.json`, `HANDOVER.md`, and `SECURITY.md`.
- **Validation:** `npm run test:gateway` passed 3/3 unit tests; `npm run test:sas` passed 5/5 mock tests; typecheck passed; full lint exited 0 with only the three existing inbox image warnings; production build passed with a temporary unreachable `DATABASE_URL`.
- **Actual two-device Synapse integration: NOT RUN.** Direct sandbox connections to `https://matrix.familychat.uk` failed during TLS setup, and no authenticated browser profiles or staging deployment access are available here. Device IDs, request delivery, acceptance, matching SAS, Done, trust, signature upload, deliberate mismatch, and post-verification encrypted messaging are therefore unknown. No success is claimed for those stages.
- The direct Matrix edge rule blocking initial `m.room.message` remains unchanged; COVE browser traffic uses the web `/api/matrix` gateway. Cross-signing bootstrap, SSSS, encrypted backup, recovery, and recovery of incoming requests emitted before React mounts remain separate limitations requiring runtime investigation.

## 2026-12-21 — Read-only deployment preflight (no deployment)

- The preflight inspected only the sandbox workspace. Host: `e2b.local` (Linux); Docker CLI: unavailable; `COVE_DIR`: unset. No deployment `runtime/` directory or `runtime/web.env` was found in the workspace or standard candidate locations. The staging origin was therefore unavailable and was not read or disclosed. No credentials were accessed or printed.
- The actual staging host, Docker context, Compose project, deployment directory, running web/edge/Synapse/PostgreSQL containers, current web image ID, and revision label **remain unidentified**. The Compose file declares project `cove`, but that does not prove the running project. The host cannot be classified as standalone staging, production, or Umbrel from this environment. `STAGING_CONFIRMED` was not set or relied upon.
- **Proposed safeguards, not executed:** positively identify standalone staging; confirm the actual Compose project, `COVE_DIR`, and origin; save the current web image ID and a rollback tag; build exact commit `5230fb68384ed0e8b075032933409e27f375b07f` with a matching OCI revision label; verify that label; recreate only `web` after approval; run `nginx -t` before reloading edge; verify reload logs, origin response, and unchanged Synapse container ID. No database migration, Synapse change, volume change, browser-storage change, Matrix device change, or encryption-key change is proposed.
- **Outstanding approval gate:** host identity and the current deployment state require host-side read-only confirmation and explicit approval. No build, deployment, container recreation, restart, reload, or other deployment action has taken place. This documentation update does not modify application code.

## 2026-12-21 — Workspace isolation verification and login rate limiting

- **Workspace isolation verified** (read-only, before code changes): active branch `arena/09dbc725-cove-family-platform` is an Arena fork of the PR #1 tip `a3ff6b9` ("Document deployment preflight and safeguards"), which equals the remote `cove-security-remediation` tip. Working tree was clean, no local copy of the original PR branch existed, and `HANDOVER.md`/`SECURITY.md` were present. The branch name differs from `cove-security-remediation` by design: Arena isolates each session on its own branch so the original PR branch is never modified.
- **Test baseline re-established** with `npm ci` (local install only; no database or deployment contact): `npm run typecheck` passed, `test:gateway` 3/3, `test:sas` 5/5 mock tests (these now run; earlier failures were only missing `node_modules`), lint 0 errors with the three pre-existing inbox `<img>` warnings.
- **P7 login rate limiting implemented (in-memory, defense-in-depth):** `src/rate-limit.ts` adds a dependency-free fixed-window limiter; `src/gateway.ts` defines per-account (`10 / 15 min`, keyed `ip:user`) and per-IP (`50 / 15 min`) budgets with an `x-forwarded-for`/`x-real-ip` key helper; `src/app/api/session/route.ts` `POST` returns generic `429` + `Retry-After` before parsing (IP scope) and before upstream `/login` (account scope). The 429 shape is identical for existing and non-existing accounts to avoid account enumeration. Synapse's own login throttling remains the primary boundary.
- **Tests:** new `tests/rate-limit.test.mjs` — 7/7 unit tests pass (window reset, per-key isolation, retry-after arithmetic, expired-bucket sweep, config validation). These are unit tests with a mock clock; **no live Synapse login-throttling integration test was run.**
- **Known limitation, documented in `src/rate-limit.ts` and `SECURITY.md`:** the limiter is per-process memory. Behind multiple load-balanced web instances the counters are not shared; a shared store (PostgreSQL/Redis) is required before multi-instance scaling. Not a substitute for MFA/passkeys or a centralized session-revocation UI.
- **Deferred per approved plan:** P3 (device lifecycle registry) and P5 (cross-signing/SSSS/recovery) are architectural and awaiting explicit design approval; nothing for them is implemented in this branch.

## 2026-12-21 — P1 plaintext-send gate hardening (static + unit tests)

- **Bypass audit of the send gate** (static analysis of `src/app/api/matrix/[...path]/route.ts`): the previous gate used raw substring tests (`path.includes("/send/")`, `path.includes("/send/m.room.encrypted/")`). Two bypass classes were identified: (1) path-traversal disguises (`/send/m.room.encrypted/../m.room.message/tx`, or `..%2f` variants that survive URL normalisation) matched the substring skip while upstream could resolve them as plaintext sends; (2) percent-encoded separators (`rooms/%21room%2Fsend%2Fm.room.message%2Ftx`) contain no literal `/send/`, skipped the gate entirely, and were forwarded verbatim. Neither was proven exploitable against a specific Synapse version (no live test), but both violated fail-closed reasoning.
- **Hardened gate** (`src/app/api/matrix/verification.ts`, now the single send-policy module): `isPermittedRoomSend()` rejects any proxied path containing `%2f`/`%5c` (case-insensitive), detects room sends case-insensitively, and permits only exact decoded event-type matches — `m.room.encrypted` or the seven native `m.key.verification.*` events. No substring skips remain.
- **Strict initial-request content validation** — the `m.room.message` exception is now limited to the exact content shape the pinned SDK sends. Evidence chain (pinned sources): matrix-js-sdk 45.4.0 `rust-crypto.js` `requestVerificationDM` → `@matrix-org/matrix-sdk-crypto-wasm` 19.3.1 `verificationRequestContent` → matrix-sdk-crypto 0.21.0 `VerificationRequest::request` → Ruma 0.18 `KeyVerificationRequestEventContent` = exactly `{msgtype, body, methods, from_device, to}` with a fixed body template `"<own_user_id> is requesting to verify your key, but your client does not support in-chat key verification. You will need to use legacy key verification to verify keys."`. The gate requires these five keys and no others (rejects `formatted_body` and any custom key), user-ID-shaped `body` prefix and `to`, device-ID-shaped `from_device`, and non-empty `methods` ⊆ {m.sas.v1, m.qr_code.scan.v1, m.qr_code.show.v1, m.reciprocate.v1} (the SDK default `ALL_VERIFICATION_METHODS`). This closes the free-text smuggling channel through fake verification requests.
- **Tests:** `tests/matrix-gateway.test.mjs` grew from 3 to 12 unit tests: all plaintext msgtypes rejected, non-message event types rejected, exact `m.room.encrypted` only (lookalikes rejected), traversal/encoded-separator disguises rejected, `/sendToDevice/` not misclassified, `/SEND/` cannot dodge the gate, 15 request-shape mutations rejected, and legit SDK traffic (encrypted sends, seven verification events, the exact DM request, sync/messages reads) still passes.
- **Residuals, not claimed closed:** a session-compromised sender can still encode limited data in user-ID-shaped fields (`to`/body prefix) of a fake request, and `m.key.verification.cancel` `reason` remains free text — clients render these only as verification metadata, not message text; a fully compromised script can already act as the logged-in user through the gateway itself. Two-device Synapse SAS DM delivery through the hardened gate **remains an integration test to run against staging** — unit tests prove gate behaviour only.
- **Validation:** typecheck clean; gateway 12/12, sas 5/5, rate-limit 7/7; lint 0 errors (three pre-existing inbox `<img>` warnings); production build passed with the documented temporary unreachable `DATABASE_URL`.

## 2026-12-21 — P2 unverified-device key-sharing policy (mock tests)

- **Decision recorded:** COVE uses the SDK's GLOBAL `globalBlacklistUnverifiedDevices` flag only — every room inherits the fail-closed default (no room keys to unverified devices); per-room overrides are deliberately not set, so sharing behaviour stays consistent as membership changes. The flag is applied immediately after `initRustCrypto()` and before `startClient()` (verified call order in `messenger.ts`: init at line ~96, policy before sync start at line ~158) so no outbound room-key event can observe the SDK default (`false`).
- **Implementation:** new `src/app/device-policy.ts` with `applyDeviceKeySharingPolicy(crypto)` — sets the flag and reads it back, throwing in `messenger.ts` if the write did not take effect (a future SDK that silently drops the write fails loudly instead of sharing keys).
- **Tests:** new `tests/device-policy.test.mjs` — 4 mock tests (write + read-back, idempotence, dropped-write detection, no side effects). Mock-level only: per-room enforcement for every existing room and outbound room-key events remains an integration test requiring a second Synapse device and is **not claimed verified**.
- **Validation:** typecheck clean; gateway 12/12, sas 5/5, rate-limit 7/7, device-policy 4/4; lint 0 errors (three pre-existing warnings).

## 2026-12-21 — P6a SAS verification timeout guard (mock tests)

- **Gap closed:** `performSasVerification` had no deadline — a request stuck in `Requested` (remote never answers) or a verifier stalled after ShowSas would leave the UI waiting forever with no terminal callback. The Rust SDK times out flows eventually, but the COVE handlers never received a guaranteed terminal event.
- **Fix** (`src/app/sas-verification.ts`): the flow now races a deadline (`SAS_VERIFICATION_TIMEOUT_MS`, 10 minutes — the Matrix spec guidance for treating verification as expired; overridable via `options.timeoutMs` for tests). On timeout: exactly one `onError("Verification timed out.")` via the existing `finished` guard, then a best-effort `request.cancel({ reason, code: "m.timeout" })` so the remote side is informed and the SDK's internal waits resolve. A late rejection from the cancelled flow is handled, not unhandled. Success before the deadline is unchanged.
- **Tests:** `tests/sas-verification.test.mjs` 5 → 8 mock tests: hung request times out with a single terminal error and cancels the SDK flow with `m.timeout`; stalled verifier after ShowSas times out; fast completion unaffected by the deadline (no spurious cancel). Mock-level only — no live two-device run.
- **Validation:** typecheck clean; sas 8/8, gateway 12/12, rate-limit 7/7, device-policy 4/4; lint 0 errors.

## 2026-12-21 — P6b incoming-verification startup race closed (mock tests)

- **Race closed:** `VerificationRequests` subscribed to `VerificationRequestReceived` only in its mount effect, but `login()` calls `startClient()` before the session state renders the panel — DM requests discovered during initial sync were emitted into the gap and never shown. This was the documented "incoming requests emitted before React mounts" limitation.
- **Fix:** new `src/app/verification-request-queue.ts` (dependency-free buffer with identity dedupe). `messenger.login()` attaches the buffering listener **before** `startClient()` and returns the queue with the session; `verification-requests.tsx` drains it on mount and merges with its live subscription (identity dedupe covers the overlap); `inbox.tsx` threads the queue through. Re-pushed requests after a drain never resurface.
- **Tests:** new `tests/verification-request-queue.test.mjs` — 5 mock tests (arrival order, identity dedupe, distinct-object separation, no resurfacing after drain, empty drain). Mock-level only; the end-to-end startup ordering is verified by code inspection and the production build — no live two-device run.
- **Validation:** typecheck clean; request-queue 5/5, sas 8/8, gateway 12/12, rate-limit 7/7, device-policy 4/4; lint 0 errors; production build passes with the documented placeholder `DATABASE_URL`.

## 2026-12-21 — P8 CSP nonce hardening, dependency verification, audit gate

- **CSP `script-src 'unsafe-inline'` removed.** Next 16's `proxy` file convention (`src/proxy.ts`) generates a fresh per-request nonce and sets the CSP header; Next.js extracts the nonce during SSR and applies it to framework scripts, bundles and inline scripts automatically. `page.tsx` is already `force-dynamic`, so nonces refresh per view and none is baked into a static artifact. Policy construction lives in `src/csp.ts`; every directive matches the previously reviewed policy exactly except `script-src`, now `'self' 'nonce-…' 'strict-dynamic' 'wasm-unsafe-eval'` (dev adds `'unsafe-eval'` only under `NODE_ENV=development`). `style-src` keeps `'unsafe-inline'` (Tailwind/React style attributes — documented residual). `next.config.ts` no longer emits a CSP header (proxy owns it; avoids duplicate-header conflicts) and keeps X-Frame-Options/X-Content-Type-Options/Referrer-Policy/Permissions-Policy.
- **Runtime verification (local production server):** `next start` + curl confirms one CSP header with the nonce and `strict-dynamic`, zero `'unsafe-inline'` in script-src, **every** `<script>` tag (inline and external) carrying the nonce, and the app markup rendering. Unit coverage: new `tests/csp.test.mjs` (6 tests). **Not claimed:** a real-browser CSP violation audit (no console-error sweep in a browser); the live preview at the session's preview URL is the user-facing smoke test.
- **Dependency check (P8 item c):** `playwright-core` and `@sparticuz/chromium` are NOT unused — they are used by the browser test harness (`tests/browser.mjs`, `tests/browser-locks.mjs`, `tests/delivery.mjs`). They stay. No dependency versions changed (matrix-js-sdk stays pinned at 45.4.0).
- **Audit gate (P8 item b):** `npm run audit:deps` (`npm audit --audit-level=high`) passes today (the four known moderate drizzle-kit/esbuild-chain findings are below the gate; tracked in SECURITY.md for a qualified dependency review — no forced upgrades). New `.github/workflows/ci.yml` runs typecheck, lint, all six unit suites and the audit gate on push/PR. The browser-harness tests are excluded from CI (Chromium download); they remain manual.
- **Validation:** typecheck clean; csp 6/6, gateway 12/12, sas 8/8, rate-limit 7/7, device-policy 4/4, request-queue 5/5 (42 unit/mock tests total); lint 0 errors (three pre-existing inbox `<img>` warnings); production build passes with the documented placeholder `DATABASE_URL` and registers the Proxy layer.

## 2026-12-21 — P1 direct Matrix edge plaintext-send restriction

- **Finding previously left open by `d65bd16`** (web-gateway-only) is now fixed in `deploy/edge.conf`. The old rule `location ~ ^/_matrix/client/[^/]+/rooms/[^/]+/send/m\.room\.message/` had two real bypasses against stock Synapse (verified against element-hq/synapse `develop` source): (1) `POST …/rooms/{id}/send/{event_type}` **without a transaction ID** is a routed, event-creating endpoint (`register_txn_path` registers `POST regex$` with `txn_id: str | None`) and the old regex required a trailing slash after the event type; (2) the legacy `api/v1` **two-segment** prefix (`client_patterns(..., v1=True)` appends `"api/v1"`) broke the `[^/]+` single-segment version match. Case variants and `%2f`-encoded tails were also unmatched.
- **New rule** (method-agnostic, `location ~*`): `^/_matrix/client/(?:[^/]+/)*rooms/[^/]+/send/m\.room\.message(?:/|%2f|$)` → `return 403`. Covers POST-without-txn, PUT-with-txn, empty txn, all prefixes (api/v1, r0, v3, unstable, future single-segment), case variants and encoded-slash smuggling. The narrow SAS-verification exception stays **exclusively** in the COVE web gateway (`/api/matrix`); the edge rule has no exception.
- **Direct Matrix client limitation (documented in edge.conf and SECURITY.md):** direct clients cannot send any plaintext `m.room.message` through this edge — including the in-room DM verification request (`requestVerificationDM` sends an `m.room.message`), so direct-client in-chat DM SAS is disabled. To-device verification flows (`/sendToDevice/` `m.key.verification.*`, the common Element flow) are unaffected. COVE web SAS is unaffected. Accepted residual (documented): `PUT /rooms/{id}/state/m.room.message/{key}` state events are out of scope of the send rule.
- **Tests:** new `tests/edge-policy.test.mjs` — 7 tests parse the real `deploy/edge.conf` and emulate nginx location matching (regex first-match-wins, `~*` = case-insensitive): PUT-with-txn blocked across 6 prefixes, POST-without-txn blocked across 4 prefixes, empty-txn/case/encoded disguises blocked, encrypted + verification + reads + sendToDevice pass through, state residual pinned as accepted, login limiter intact.
- **Nginx validation (no deployment):** `deploy/validate-edge.sh` renders the config with placeholder hosts (as `setup.sh` does) and runs `nginx -t` only. Local sandbox has no nginx binary (and the prebuilt-binary CDN is outside the allowlist), so local validation used crossplane (NGINX Inc's official config parser): **syntax OK** on the http-wrapped config, plus a second-engine (python re ≈ PCRE subset) match cross-check **13/13**. CI now installs nginx and runs `validate-edge.sh` for a real `nginx -t` — that CI step is written but has not executed yet; treat real-`nginx`-binary validation as pending first CI run / next pre-deploy pass.
- **Validation:** test:edge 7/7; all prior suites unchanged and green (gateway 12, sas 8, rate-limit 7, device-policy 4, request-queue 5, csp 6); typecheck and lint clean (three pre-existing inbox `<img>` warnings).

## 2026-12-21 — P2 receive-side authenticity indicators

- **Implemented** with the pinned SDK's read-only `getEncryptionInfoForEvent()` (matrix-js-sdk 45.4.0 `crypto-api/index.d.ts:396–401`): new `src/app/authenticity.ts` maps `EventEncryptionInfo {shieldColour, shieldReason}` to three visible states — **verified** (NONE with no reason), **unverified** (UNVERIFIED_IDENTITY, "Encrypted by an unverified user"), **unknown/unsigned** (UNSIGNED_DEVICE, UNKNOWN_DEVICE, AUTHENTICITY_NOT_GUARANTEED, VERIFICATION_VIOLATION, MISMATCHED_SENDER, MISMATCHED_SENDER_KEY, SENT_IN_CLEAR, the SDK's UNKNOWN bug marker, stray reason codes, and events with no encryption info). The mapping fails closed: nothing not positively clean is ever shown as verified.
- **Presentation only:** no message is discarded or hidden, no keys are touched, and no device/user verification status is read or written — the badge is a visible label (`AuthenticityBadge`, verified/unverified/unknown/unsigned with per-state colour and tooltip). Messages render immediately without an indicator and gain one when the async info resolves; a stale enrichment pass is dropped if a newer refresh started meanwhile (monotonic `refreshSeq` guard in `messenger.ts`).
- **UI wiring:** incoming messages (`!mine`) show the badge above the message text (`inbox.tsx`); styles added to `globals.css` (green/amber/red). Own messages are not badged (the local device is the reference point); this is a documented scope choice.
- **Tests:** new `tests/authenticity.test.mjs` — 7 mock tests using the REAL SDK enums (drift detection: if a future matrix-js-sdk changes `EventShieldColour`/`EventShieldReason` values or adds reason codes, the exhaustive mapping table fails until re-audited), fail-closed cases (null/undefined/stray reason/unknown colour), label/title presence, and `react-dom/server` render tests of the actual badge component (visible label + state class + distinct markup per state).
- **Verification level:** mock/unit tests + `react-dom/server` markup render + typecheck + production build. **Not claimed:** visual inspection in a live browser session with real encrypted traffic (needs staging with two devices); the sample-mode preview shows no badges because sample messages carry no encryption info.
- **Validation:** authenticity 7/7; all suites green (gateway 12, sas 8, rate-limit 7, device-policy 4, request-queue 5, csp 6, edge 7); typecheck and lint clean; production build passes with the documented placeholder `DATABASE_URL`.

## 2026-12-21 — Scope discipline: strong family privacy, manageable administration

**Direction from the project owner:** do not let the security audit expand COVE into unnecessary complexity. Ten properly implemented security features beat thirty partial ones. The objective is strong family privacy with manageable administration.

**Working rules from this decision:**
- Freeze on new security features beyond the core list below. Remaining audit findings are documented as accepted residuals, not built, unless the owner adds them to the core list.
- Every security feature must be complete: implemented, tested at the honest level, documented with its residual. No half-built layers (the trap in the old P3 design: a lifecycle database, tombstones, enrollment service and operator-auth system before a single revocation worked).
- Prefer small, focused modules — the current pattern (rate-limit ~100 lines, device-policy ~35, request-queue ~40, authenticity ~130, each with focused tests) is the target shape.

**Core ten (all ten complete — the security work is now frozen):**
1. E2EE via pinned Matrix Rust SDK 45.4.0, no custom crypto — done.
2. No plaintext sends: strict web-gateway gate + direct edge rule — done.
3. Room keys only to verified devices (outbound fail-closed) — done.
4. Receive-side authenticity states (verified/unverified/unknown-unsigned) — done.
5. SAS verification that cannot hang or race (timeout + startup buffering) — done.
6. Login/session protection (strict cookie, device binding, rate limiting) — done.
7. XSS containment (nonce-based strict CSP) — done.
8. Regression discipline (CI, audit gate) — done; this is how the other nine stay properly implemented. Suite now 77 tests / 10 modules.
9. Recovery, key-only: SDK cross-signing + SSSS + key-backup flows behind one recovery key (shown once, stored offline, paste to unlock; wrong key fails safe) — done at mock level; staging checklist below.
10. Device revocation, minimal: user deletes own device (Synapse UIA, password re-entry); lost/stolen runbook = delete device + reset that member's password with `logout_devices`. Synapse is the device registry — **no separate lifecycle database** (shape confirmed by owner 21 Dec) — done at mock level.

**Cut from earlier plans (documented residuals, not built):** the `cove_lifecycle` database/tombstone/operator-auth design (DEVICE-LIFECYCLE-DESIGN.md retained as reference only), enrollment service and server-issued device IDs, per-room key-policy engine, further CSP/limits tuning, APNs/push hardening (separate iOS repo), MFA/passkeys (future, would replace the password as root credential).

## 2026-12-21 — Core #10: self-service device revocation (runbook model)

- **Confirmed shape (owner):** runbook, no new database. Synapse is the device registry. Implementation: `src/app/device-revocation.ts` (UIA `m.login.password` auth dict via the pinned SDK's `client.deleteDevice(deviceId, auth)` — client.d.ts:3214 — through the COVE gateway's existing `devices` allowlist), with guardrails: current device refused (that is logout), password required before any call, clear failure mapping (M_FORBIDDEN → "Password check failed. The device was not removed."), generic failure never claims success. `devices.tsx` shows "Remove device" on own devices with an inline password confirmation form.
- **Runbook documented in SECURITY.md:** remove device (tokens revoked) → if password may be compromised, admin resets the password with `logout_devices: true` → re-login and SAS re-verify. Accepted residuals recorded: deleted device IDs can be recreated by login with the old ID + password (closed operationally by password rotation), UIA failures throttled by Synapse only, password remains the root credential (MFA/passkeys frozen as future replacement).
- **Tests:** `tests/device-revocation.test.mjs` 8/8 mock tests (auth dict shape, current-device refusal, password required, wrong-password mapping, generic failure honesty, empty id/user guards). Mock-level: the SDK call is faked; real Synapse UIA deletion remains a staging test.
- **Validation:** revocation 8/8; typecheck and lint clean.

## 2026-12-21 — Core #9: recovery (key-only), complete at mock level

- **Confirmed shape (owner):** one recovery key, generated at setup, shown once
  (re-entry confirmation before it returns to the SDK), stored offline by the
  user; unlock = paste the key; wrong key fails safe (clear message, no resets).
  No passphrase option, no escrow, no COVE-side key custody.
- **Implementation:** `src/app/recovery.ts` (`setupRecovery`, `restoreRecovery`,
  `RecoveryKeySlot` + `makeSecretStorageCallbacks`; key enters the SDK only via
  the `getSecretStorageKey` crypto callback from session memory),
  `src/app/recovery-panel.tsx` (Privacy panel card: setup / one-time key display
  / restore / status), `messenger.ts` wires `cryptoCallbacks` into
  `createClient`, `inbox.tsx` mounts the card and clears the key slot on
  sign-out. `matrix-js-sdk` pinned exact `45.4.0`. Flow, fail-safe guarantees
  and accepted residuals documented in SECURITY.md ("Recovery — key-only").
- **Tests:** `tests/recovery.test.mjs` — 13/13 orchestration mock tests (setup
  order + one-time backup creation, cancel-without-writes, no double setup,
  restore order, wrong-key fail-safe with zero SDK calls, mid-flow mismatch →
  wrong-key mapping, missing/untrusted backup stops, in-memory-only slot, key
  never in errors). Whole repo 77/77 across 10 suites; typecheck 0 errors; lint
  0 errors (3 pre-existing `<img>` warnings); `npm run build` succeeds.
- **Staging checklist (NOT run here — no live Synapse in this sandbox):**
  1. Device A: setup recovery (password UIA), copy key; assert SSSS account data
     server-side and no key material in COVE logs/storage.
  2. Fresh device B: login → paste key → assert cross-signing ready, backup
     trusted, and known historical events from A actually decrypt (decryption is
     decisive; restore counts alone are not proof).
  3. Wrong key on B: clear error, nothing created/reset (compare account data
     and `/room_keys/version` before/after).
  4. Lost key with no remaining crypto state: history unrecoverable (expected).

## Development history and reviewed variants

Three distinct implementations have been discussed/reviewed. Do not merge their assumptions:

1. **Original COVE bespoke implementation** — used libsodium primitives, custom pairwise/group messaging and a custom backend. Review identified plaintext private-key persistence in browser storage, login/session cookie defects, unsafe group decryption fallback and ratchet/recovery weaknesses.
2. **Matrix-based implementation** — moved to Matrix Synapse, PostgreSQL and Matrix Olm/Megolm. This is the more established protocol ecosystem, but the reviewed archive still had release blockers and incomplete native iOS/APNs integration. Matrix is a candidate architecture, not yet a final decision.
3. **Muse implementation** — a separate Next.js/PostgreSQL application using libsodium primitives, a custom pairwise chain and custom sender-key group encryption. Review identified that its pairwise design is not a full Double Ratchet, multi-device replay sequencing may collide, group membership changes do not reliably rotate keys, the Swift iOS app is incomplete, and tests do not validate full application workflows. Do not treat it as production-ready.

The latest uploaded archive reviewed was named `private-family-messaging-platform (1).zip` (Muse variant). It has not been imported into this repository.

## Current architecture decision

**Architecture approved by the user on 2026-12-20: Matrix/Synapse.** Use the V3 Matrix-based build as the baseline for the next integration phase. This approval selects the architecture; it does not waive security, deployment or release gates.

Preferred direction for investigation: use a mature, established messaging protocol and maintained clients rather than maintaining a bespoke cryptographic protocol. Matrix is a candidate, but must be assessed against the requirements for self-hosting, native iOS, APNs, metadata, account/device management and operational complexity.

Do not start another rewrite until a short architecture decision record compares the viable options and the user approves one.

## Release blockers / acceptance gates

Before any family production use:

- Reproducible clean build and deployment.
- Authentication, session expiry, logout and revocation tested.
- Server-side authorisation and strict family/conversation isolation.
- Cryptographic protocol and client implementations independently reviewed; no home-grown protocol presented as equivalent to Signal/Matrix security.
- Device verification and new-device trust behaviour enforced, not merely displayed.
- Group membership additions/removals trigger correct key changes.
- Multi-device delivery, ordering, replay protection and recovery tested end-to-end.
- Private keys protected using appropriate platform secure storage; no plaintext private keys in browser localStorage/sessionStorage.
- Native iOS app actually builds and runs; Keychain and APNs tested on physical devices.
- Push payloads contain no message plaintext or sensitive content.
- Backups encrypted, scheduled, retained and successfully restored.
- Database not exposed publicly; secrets not committed to Git.
- Dependency/security audit and documented residual risks.

A source-code review alone is not a penetration test or security certification. Never claim a control is implemented or tested without evidence.

## Infrastructure constraints

- Primary host: Umbrel.
- Deployment preference: Portainer / Docker Compose.
- Database should remain on a private internal Docker network.
- Remote access preference: owner's tunnel; do not require every family member to run Tailscale or another VPN.
- No TrueNAS or UDM Pro in the current setup.
- APNs is an unavoidable Apple service dependency for native iOS push notifications; this does not require Apple to receive message contents.

## Working rules for future sessions

1. Start by reading this file and the repository state.
2. Identify the exact source version/commit being reviewed.
3. Never assume a ZIP discussed in a previous session is available unless it is attached or imported into the repository.
4. Keep a concise change log and update this handover after material decisions.
5. Prefer small, reviewable commits and branches; do not overwrite a known-good baseline.
6. Never commit credentials, private keys, production databases, APNs keys or real family message data.
7. Keep the repository private.
8. Separate verified findings from assumptions and recommendations.
9. Do not deploy to the live family environment until the release gates above pass.

## Immediate next steps

1. Architecture decision made: Matrix/Synapse approved as the messaging and encryption foundation.
2. Extract the uploaded unified candidate ZIP and import the V3 application source tree into this branch, preserving V1/V2 as reference material.
3. Verify the source tree, dependencies and Compose configuration; do not deploy yet.
4. Run a reproducible build and automated tests.
5. Address authentication, device verification, key recovery, push notifications, backups and iOS release blockers in priority order.

## Session starter prompt

"Continue the COVE family messaging project using this repository as the project record. Read HANDOVER.md first. Do not assume any uncommitted ZIP or prior chat context is available. Confirm the current branch, latest commit and source baseline. Summarise the current state and the single next task before changing code. Preserve the self-hosted Umbrel/Portainer requirement, private repository, family-only access and end-to-end encryption. Do not invent cryptography or claim tests passed without running them. Update HANDOVER.md after material changes."


## 2026-12-20 unified candidate update

Three unique ZIP builds were compared. A unified development candidate was assembled using V3 (Matrix/Synapse) as the starting source tree. V1 and V2 are retained unchanged as reference archives inside the candidate ZIP. Their custom cryptographic implementations were not merged into Matrix.

See [COVE-INTEGRATION-REVIEW.md](COVE-INTEGRATION-REVIEW.md) for the comparison, migration plan and security gates.

The candidate remains **staging only and not production-cleared**. The user has approved Matrix/Synapse as the underlying messaging and encryption foundation. Proceed with V3 as the baseline while retaining the release gates below.

The full candidate ZIP `COVE-unified-candidate.zip` has been uploaded to this branch. It is stored as an archive; the application source tree is not yet expanded into normal repository folders. The archive contains the V3 working tree and the three original build ZIPs for reference.


## Architecture approval — 2026-12-20

The user explicitly approved Matrix/Synapse as COVE's underlying messaging and encryption foundation. V3 is the selected starting baseline. Do not mix V1/V2 bespoke cryptographic code into the Matrix implementation. Continue to treat the app as staging-only until the documented security and operational gates pass.


## 2026-12-20 — architecture approved and staging audit

The user approved Matrix/Synapse as the COVE messaging and encryption foundation. Continue with the V3 Matrix-based candidate; do not merge V1/V2 custom cryptography.

The unified candidate ZIP is uploaded to this branch as `COVE-unified-candidate.zip`. The branch also contains the integration review and this handover. The ZIP is still an archive: its application files have not yet been expanded into tracked repository folders.

Initial static deployment audit found a confirmed build blocker: the archive has no `package-lock.json`, while its Dockerfile runs `npm ci`. A clean install therefore fails immediately. A lockfile must be generated and committed before the image can build reproducibly. A lockfile generation attempt in the review environment timed out; no lockfile was created.

The Compose file expects a prebuilt local `cove-web:local` image; it has no `build:` stanza. This is compatible only if the image is built separately on the target Docker engine as the README instructs. The web image build and Compose deployment have not been run here because Docker is unavailable in the review environment.

Do not deploy yet. Next work: expand the archive into a tracked source tree, generate and validate the lockfile, fix any build/type/test failures, then validate the Compose configuration and runtime on a Docker-capable staging host. No live family data.
