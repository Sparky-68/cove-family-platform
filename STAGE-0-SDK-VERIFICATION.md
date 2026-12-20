# Stage 0 — Matrix SDK verification

**Status: LOCAL BUILD AND STATIC CHECKS PASSED — RUNTIME VERIFICATION OUTSTANDING.**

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

## Local verification addendum — 20 December 2026

The following checks were subsequently completed on a local Mac checkout of this feature branch.

### Environment and dependencies

- `npm ci`: completed successfully.
- `matrix-js-sdk`: 45.4.0.
- `@matrix-org/matrix-sdk-crypto-wasm`: 19.3.1.
- npm reported 4 moderate vulnerabilities.
- Four package install scripts were not approved. No script approval was granted.

### Installed declarations inspected

Inspected the installed declarations for:

- `client.d.ts`
- `crypto-api/index.d.ts`
- `crypto-api/keybackup.d.ts`
- `crypto-api/verification.d.ts`
- `matrix.d.ts`

Confirmed the public `MatrixClient.getCrypto()` access point and inspected the recovery, secret storage, backup and verification signatures.

Important findings:

- `initRustCrypto()` supports IndexedDB and optional storage encryption parameters.
- Secret storage uses an application-provided `getSecretStorageKey` callback.
- Cross-signing and secret-storage setup have explicit reset options.
- Backup restoration returns total and imported key counts.
- SAS and QR verification use separate methods.
- QR generation can return undefined when prerequisites are unavailable.

### Compile-only test

Added:

`tests/matrix-sdk-stage0.types.ts`

The test checks the presence of selected recovery methods and references selected SDK result types.

`npm run typecheck`: PASS.

This is a partial API compatibility check. It does not yet validate every callback signature, options object, verification interface or recovery lifecycle requirement.

### Project validation

| Command | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run lint` | FAIL — 1 JSX apostrophe error in `src/app/inbox.tsx`, 3 image warnings |
| `npm run build` | BLOCKED — `DATABASE_URL` missing during `/api/health` page-data collection |

The build compiled successfully and its TypeScript phase completed before the configuration error.

### Working tree and safety

- Only untracked file: `tests/matrix-sdk-stage0.types.ts`.
- `package.json` and `package-lock.json` unchanged by local verification.
- No application source changes.
- No live crypto operations.
- No database or deployment changes.
- No changes to `main`.

### Historical outstanding work — superseded by latest results

The following items were outstanding at the time of the original addendum. Their latest status is recorded in the verification section below.

1. Expand the compile-only test to cover all required public API signatures and callback types.
2. Review the four moderate npm audit findings.
3. Resolve or separately document the existing lint error.
4. Determine a safe, non-production configuration for build validation.
5. Re-run checks and record the final results.

**Status: PARTIALLY VERIFIED — Stage 0 remains open. Stage 1 is not authorised.**


## Latest local verification — 20 December 2026

This section supersedes earlier validation results in this report.

### Confirmed results

| Check | Result |
|---|---|
| npm ci | PASS |
| Matrix SDK | 45.4.0 |
| Crypto WASM | 19.3.1 |
| Expanded recovery API TypeScript checks | PASS |
| New test-file ESLint | PASS |
| Full project ESLint | PASS — zero errors, three image warnings |
| Production build | PASS — temporary unreachable local DATABASE_URL |

The production build used a deliberately unreachable local database URL.
No production database was accessed.

### Dependency security

npm audit reported four moderate findings associated with:

- drizzle-kit 0.31.10
- @esbuild-kit/esm-loader 2.6.5
- @esbuild-kit/core-utils 3.3.2
- esbuild 0.18.20

The dependency chain was investigated. Updating Drizzle Kit to 0.31.11 does not remove the obsolete loader.

Decision: leave dependencies unchanged. Do not use forced upgrades or unverified overrides. Reassess when an appropriate stable upstream fix is available.

### Browser Web Locks regression test — PASS

- Executed locally on macOS using Brave via `COVE_BROWSER_PATH`.
- Confirmed two tabs in the same browser context cannot acquire the same active exclusive lock.
- Confirmed closing the owning tab releases the lock for the second tab.
- Test uses a configurable browser executable; no Linux-only Chromium binary is required.

### Outstanding runtime verification — NOT VERIFIED

- Browser restart and IndexedDB persistence.
- Matrix device identity continuity.
- Synapse integration.
- Cross-signing and Secure Secret Storage.
- Encrypted room-key backup and recovery.
- New-device verification and revocation.
- Server-side device lifecycle registration and enforcement.

Compile-time checks and a successful build do not prove encryption persistence or recovery works at runtime.

### Safety and scope

- No production database or Synapse deployment accessed.
- No live cryptographic operations performed.
- No dependency or database schema changes made.
- No deployment secrets or configuration changed.
- Stage 1 has not started.

**FINAL STATUS: Stage 0 remains OPEN pending runtime and integration verification.**

**STOP: Stage 1 is not authorised.**

## Post-logout-change local verification — 20 December 2026

After pulling the logout sequencing change, the user ran:

| Command | Result |
|---|---|
| `npm run lint` | PASS — zero errors, three Next.js image-optimisation warnings |
| `npm run build` without DATABASE_URL | Compiled and passed TypeScript, then stopped at page-data collection because DATABASE_URL was required |
| `DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build" npm run build` | PASS — full build, TypeScript, page-data collection and static generation |

The temporary unreachable URL satisfied build-time configuration only. No database connection was made and no production database was accessed.

The logout source change is therefore statically checked and build-checked, not runtime-tested. Synapse logout, concurrent-tab logout and actual upstream token revocation remain unverified.

**Stage 0 summary:** dependency install/version checks, compile-only API checks, lint, production build and the Chromium Web Locks regression test have passed locally. Runtime crypto persistence/restart, device identity continuity, Synapse integration, recovery and Safari/iOS remain unverified. Stage 0's static verification is complete; the runtime acceptance gates remain open.