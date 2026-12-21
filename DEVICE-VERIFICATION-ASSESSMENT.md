# COVE device verification and trust assessment

## Root cause of the reported room-key failure

The SDK error “The sender has disabled encrypting to unverified devices” is consistent with COVE's intentional `globalBlacklistUnverifiedDevices = true`: while creating/sharing a room session, the sender excludes recipient device keys that its local crypto store does not consider verified. This policy remains enabled.

The recovery status screen calls `getDeviceVerificationStatus(userId, deviceId)` for COVE's **current** user and device. That result says whether this device is verified in this client's trust view; it does not say whether the sender has verified the recipient's device. Cross-signing public keys being unavailable and SSSS being incomplete are separate status facts. They explain missing cross-device recovery/cross-signing continuity but do not, by themselves, prove why a particular recipient device was excluded.

Before this change, the Conversation info device panel used `setDeviceVerified(userId, deviceId, true)` after a fingerprint comparison. In SDK 45.4.0 this sets `LocalTrust.Verified` for that device in the current client's Rust crypto store. It is a local trust override, not an interactive exchange with the other device and not proof of cross-signing. A “Verified” display on one account must not be interpreted as the other account having verified that device.

Existing ciphertext created while the recipient was unverified is not guaranteed to become decryptable after later verification. Verification allows future session sharing under the current policy; it does not regenerate or rewrite past encrypted events.

## Implemented interactive SAS flow

The device panel now uses pinned SDK 45.4.0 public APIs:

1. `CryptoApi.requestDeviceVerification(userId, deviceId)` starts a to-device request.
2. Incoming requests arrive via `CryptoEvent.VerificationRequestReceived`; pending requests are also read with `getVerificationRequestsToDeviceInProgress(userId)` when the panel opens.
3. The recipient must choose `VerificationRequest.accept()`.
4. Either party can start `request.startVerification("m.sas.v1")` after the request reaches `VerificationPhase.Ready`.
5. `Verifier.verify()` runs the exchange. The UI displays SDK `ShowSasCallbacks.sas.emoji` (or the SDK's decimal SAS fallback) and only the user-confirmed match calls `ShowSasCallbacks.confirm()`. Mismatch/cancel calls the SDK cancellation path.
6. On completion, COVE re-reads `getDeviceVerificationStatus(otherUserId, otherDeviceId)` and reports verified only if the SDK reports it. Failure/cancellation is reported without setting local trust.

The old direct fingerprint `setDeviceVerified()` shortcut is removed. The global blacklist remains enabled. No cross-signing, Secret Storage, backup, device ID, or login operation was added.

## Remaining limitations

- COVE currently has no QR payload renderer/scanner. The SDK's `generateQRCode()` can return payload bytes only when the request is ready, the peer supports scanning, and local cross-signing keys are available. The observed accounts report cross-signing keys unavailable. The UI currently offers SAS and clearly states QR is unavailable.
- The current Devices panel lists devices belonging to conversation members. It does not expose a current-account device revocation workflow. `MatrixClient.deleteDevice(deviceId, auth?)` is an own-account server operation with UIA requirements; it was not added or called. Do not confuse setting local trust to unset with server-side device revocation.
- Cross-signing bootstrap, SSSS, recovery-key protection, backup creation/restore and new-device recovery remain unimplemented. The existing [Phase 2 assessment](PHASE-2-RECOVERY-FOUNDATION-ASSESSMENT.md) remains the separate recovery plan and no reset/overwrite is authorized.
- The current verification API flow requires both people to be online. Open a conversation and use **Verify devices** in its header. The device list loads automatically; the target user accepts the request. Both users compare the SAS values out of band and confirm. Keep the display instructions clear and never confirm when values differ.

## Test status

`tests/device-verification.mjs` checks the public API flow wiring, cancellation/mismatch paths, the trust re-read, absence of direct local trust override, absence of recovery mutations, and that the global blacklist remains true. These are source-contract checks, not a Matrix protocol simulation.

No login was performed with `cove-test1` or `cove-test2` in this work because credentials/session authorization were not provided. No live Matrix device, crypto store, backup or key was accessed. A disposable Synapse integration test is still needed to confirm both clients' request/accept/SAS confirmation and recipient room-key delivery, plus cancellation, mismatch and revocation behavior.
