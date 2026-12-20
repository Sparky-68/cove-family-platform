# Stage 0 — Matrix SDK verification

**Status: BLOCKED — review required before Stage 1.**

## Scope and safety

This commit is limited to the exact Matrix SDK dependency pin and this verification report. No application source, recovery UI, encryption keys, databases, secrets, production Synapse, or Umbrel deployment were accessed or changed. No cryptographic operation was executed. No mocks are used to claim cryptographic functionality.

## Dependency state

Inspected the branch's `package.json` and `package-lock.json`.

| Package | Result |
|---|---|
| `matrix-js-sdk` manifest | Pinned exactly to `45.4.0` |
| `matrix-js-sdk` lockfile | `45.4.0` |
| `@matrix-org/matrix-sdk-crypto-wasm` lockfile | `19.3.1` (preserved) |
| Lockfile format | npm lockfile v3 |

The lockfile already resolved the SDK to 45.4.0 and Crypto WASM to 19.3.1. The only lockfile content change was the root dependency range becoming the exact version; transitive resolutions and integrity values were retained.

## Execution environment limitation

The available GitHub repository connector can read and commit repository files, but it does not provide a checked-out working tree, shell, Node.js process, npm, or access to installed `node_modules`. Consequently, I could not truthfully perform any of the following:

- `npm ci` against the repository's existing lockfile.
- Inspect actual installed declaration files under `node_modules/matrix-js-sdk`.
- Compile an isolated TypeScript API verification test against the installed package.
- Run `npm run typecheck`, `npm run lint`, or `npm run build`.

These checks are **not run**, not passed. No TypeScript API test file has been added because doing so without compiling against the installed declarations would create an unverified test and could falsely imply API compatibility.

## Declaration files and API signatures

**Installed declaration files inspected: none.** The following declarations remain to be inspected in the local installation after `npm ci`:

- `node_modules/matrix-js-sdk/lib/client.d.ts` (or the actual resolved declaration path exposed by the package exports)
- `node_modules/matrix-js-sdk/lib/crypto-api/index.d.ts`
- `node_modules/matrix-js-sdk/lib/crypto-api/keybackup.d.ts`
- `node_modules/matrix-js-sdk/lib/crypto-api/verification.d.ts`
- The declaration files defining `CryptoCallbacks`, `CreateSecretStorageOpts`, `BootstrapCrossSigningOpts`, `GeneratedSecretStorageKey`, `KeyBackupRestoreOpts`, `KeyBackupRestoreResult`, `VerificationRequest`, and `Verifier`

The following API names are the Stage 0 verification targets, **not declaration-verified findings**:

- `MatrixClient.initRustCrypto()`
- `CryptoApi.bootstrapCrossSigning()`
- `CryptoApi.bootstrapSecretStorage()`
- `CryptoApi.createRecoveryKeyFromPassphrase()`
- `CryptoCallbacks.getSecretStorageKey`
- `CryptoApi.checkKeyBackupAndEnable()`
- `CryptoApi.isKeyBackupTrusted()`
- `CryptoApi.loadSessionBackupPrivateKeyFromSecretStorage()`
- `CryptoApi.restoreKeyBackup()`
- `CryptoApi.requestOwnUserVerification()`
- SAS verification through `VerificationRequest.startVerification("m.sas.v1")` and verifier callbacks
- QR verification through `VerificationRequest.generateQRCode()` and `scanQRCode()`

Callback parameter types, tuple/result types, required options, overloads, and return types remain **unverified against the installed declarations**. In particular, do not rely on remembered or web-documentation signatures as a substitute for the local compiler gate.

## Required completion gate

Run these steps in a trusted local checkout of this exact branch:

1. Confirm Node/npm versions and clean working tree.
2. Run `npm ci`; record the complete result and confirm SDK 45.4.0 / WASM 19.3.1 with `npm ls matrix-js-sdk @matrix-org/matrix-sdk-crypto-wasm`.
3. Inspect the package's actual declaration entry points and the crypto/verification declaration files listed above.
4. Add a compile-only, isolated TypeScript API verification test. Use `satisfies`, explicit callback assignments, and typed function references to check every requested API, options object, callback signature, and result type. Do not instantiate a live client or perform crypto operations.
5. Run `npm run typecheck`, `npm run lint`, and `npm run build`; record exact outcomes.
6. Commit the verified test and completed report to this feature branch.

## Result

The exact dependency pin is committed. Stage 0 is **not complete** because npm installation, installed declaration inspection, the compile-only API test, and project validation commands could not be executed in this environment.

**STOP: no Stage 1 work is authorised or performed.**
