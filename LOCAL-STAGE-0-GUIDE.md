# Local Stage 0 Verification Guide (Owner's Mac)

## Purpose and limits

Use this procedure on the owner's Mac to complete the local, compile-time checks for the exact Matrix SDK dependency pin on branch `cove-crypto-persistence-recovery-2026-12-20`.

This guide does **not** authorise Stage 1, recovery implementation, live crypto operations, production Synapse access, Umbrel access, deployment changes, database changes, or secret/runtime-configuration inspection. It does not require sharing GitHub credentials, tokens, `.env` files, or configuration values.

The Stage 0 report currently records:
- `matrix-js-sdk` pinned to exactly `45.4.0`.
- `@matrix-org/matrix-sdk-crypto-wasm` locked to `19.3.1`.
- The lockfile is npm lockfile v3.
- Installed declaration inspection and all local checks are still outstanding.

## One ordered Terminal procedure

Open Terminal on the Mac. The commands below assume the repository is in `~/Projects/cove-family-platform`. If it is elsewhere, change only the `cd` path in step 2.

### 1. Record Node and npm versions

```bash
node --version
npm --version
git --version
```

If `node` or `npm` is not found, stop and install/use the project's approved Node.js version before continuing. Do not change project dependencies to work around a local Node installation problem.

### 2. Clone the repository, or update an existing checkout

For a **new checkout**:

```bash
mkdir -p ~/Projects
cd ~/Projects
git clone git@github.com:Sparky-68/cove-family-platform.git
cd cove-family-platform
git fetch origin
git switch --track origin/cove-crypto-persistence-recovery-2026-12-20
```

If SSH access is not configured, use the normal GitHub sign-in flow already approved on the Mac (for example, GitHub CLI). Do not paste a personal access token into Terminal commands, this guide, or a chat.

For an **existing checkout**:

```bash
cd ~/Projects/cove-family-platform
git fetch origin
git switch cove-crypto-persistence-recovery-2026-12-20
git pull --ff-only origin cove-crypto-persistence-recovery-2026-12-20
```

If the branch does not exist locally, use:

```bash
git switch --track origin/cove-crypto-persistence-recovery-2026-12-20
```

Do not use `git reset --hard`, force-push, or discard local work. If Git reports local changes or a branch divergence, stop and resolve that with the owner before proceeding.

### 3. Confirm branch and clean working tree

```bash
git branch --show-current
git status --short
git log -1 --oneline
```

The branch name must be exactly:

```text
cove-crypto-persistence-recovery-2026-12-20
```

`git status --short` must produce no output before installation. If it does not, stop; do not overwrite or stash work without reviewing it.

### 4. Run a clean lockfile installation

```bash
npm ci
```

This installs the exact dependency tree from the committed lockfile. It may replace the local `node_modules` directory; it does not change application source, deployment, databases, or runtime secrets.

If it fails, preserve the error output and stop. Do not run `npm install` as a workaround and do not edit the lockfile.

### 5. Confirm the installed SDK and Crypto WASM versions

```bash
npm ls matrix-js-sdk @matrix-org/matrix-sdk-crypto-wasm
node -e "for (const p of ['matrix-js-sdk','@matrix-org/matrix-sdk-crypto-wasm']) { const f=require.resolve(p + '/package.json'); const j=require(f); console.log(p + ': ' + j.version + ' (' + f + ')'); }"
```

Expected versions:

```text
matrix-js-sdk: 45.4.0
@matrix-org/matrix-sdk-crypto-wasm: 19.3.1
```

If the second command reports that a package's `package.json` is not exported, that is not by itself an installation failure. Use the `npm ls` output as the installed-version check and continue to declaration discovery. Do not change package exports.

### 6. Locate and inspect the actual installed TypeScript declarations

First identify the package's declared type entry and matching declaration files:

```bash
node -e "const p=require('./node_modules/matrix-js-sdk/package.json'); console.log(JSON.stringify({types:p.types,typings:p.typings,exports:p.exports},null,2))"
find node_modules/matrix-js-sdk -type f -name '*.d.ts' | sort
```

Then search the installed declarations for the requested APIs and types:

```bash
rg -n -C 4 'initRustCrypto|bootstrapCrossSigning|bootstrapSecretStorage|createRecoveryKeyFromPassphrase|getSecretStorageKey|checkKeyBackupAndEnable|isKeyBackupTrusted|loadSessionBackupPrivateKeyFromSecretStorage|restoreKeyBackup|requestOwnUserVerification|startVerification|generateQRCode|scanQRCode' node_modules/matrix-js-sdk
rg -n -C 5 'CryptoCallbacks|CreateSecretStorageOpts|BootstrapCrossSigningOpts|GeneratedSecretStorageKey|KeyBackupRestoreOpts|KeyBackupRestoreResult|VerificationRequest|Verifier|ShowSas|UIAuthCallback' node_modules/matrix-js-sdk
```

Inspect the full relevant declaration files with `less` (press `q` to exit), using the paths actually returned by `find` and the package's `types`/`exports` metadata:

```bash
less <actual-client-declaration-path>
less <actual-crypto-api-declaration-path>
less <actual-key-backup-declaration-path>
less <actual-verification-declaration-path>
```

Do not assume the paths listed in the earlier report are correct until the installed package's exports and file listing confirm them. Record:
- Exact declaration file paths.
- Each method's full signature, including overloads.
- Required and optional options properties.
- Callback argument and return types.
- Promise result types and relevant result/interface fields.
- SAS and QR method signatures and verifier event/callback types.

The APIs to account for are `initRustCrypto()`, `bootstrapCrossSigning()`, `bootstrapSecretStorage()`, `createRecoveryKeyFromPassphrase()`, `CryptoCallbacks.getSecretStorageKey`, `checkKeyBackupAndEnable()`, `isKeyBackupTrusted()`, `loadSessionBackupPrivateKeyFromSecretStorage()`, `restoreKeyBackup()`, `requestOwnUserVerification()`, SAS verification and QR verification.

**Important:** the compile-only API verification test has not yet been added. Its types and assignments must be written from the declarations actually inspected, not guessed from web documentation or an earlier summary. Keep it isolated as a test-only TypeScript file; do not change application source. It must use typed references/assignments and compile-time checks only. It must not instantiate a live client, call these APIs, bootstrap keys, request verification, or perform any cryptographic operation. If any API is absent or its declaration is ambiguous, record that as unsupported/uncertain rather than bypassing the compiler.

### 7. Run project validation

After the isolated compile-only API test has been prepared from the installed declarations:

```bash
npm run typecheck
npm run lint
npm run build
```

Run each command separately and record its exit status. A command that fails is a failure to report, not a reason to edit application code during this verification task. The production build may create local build output (for example, `.next`); do not deploy it.

### 8. Check the final working tree

```bash
git status --short
git diff -- package.json package-lock.json
```

The verification test and report may be new/changed files. The only permitted dependency changes remain the exact SDK pin and its corresponding lockfile root entry; do not accept unrelated dependency or application-source changes.

## Capturing results for review

For a complete Terminal transcript, start a recording before step 1:

```bash
script -q "$HOME/Desktop/COVE-Stage-0-$(date +%Y%m%d-%H%M%S).log"
```

Run the procedure in that Terminal session. At the end, type:

```bash
exit
```

This closes the transcript. Review the log locally before sharing it. Remove any accidental private paths, usernames, tokens, passwords, environment values, or other sensitive output. These commands should not need secrets or runtime configuration; never add `env`, `printenv`, `cat .env`, credential-dump, or deployment-inspection commands.

For review, provide:
1. Node, npm and Git versions.
2. The `npm ci` completion result.
3. The two installed package versions from `npm ls`.
4. Declaration file paths and the relevant signatures/options/return types (or a redacted transcript containing those sections).
5. The isolated compile-only test file.
6. Exact pass/fail outcomes and exit codes for typecheck, lint and build.
7. Final `git status --short` and the commit SHA, if the owner later commits the verification artifacts.

Do not share the full transcript if it contains information you would not normally publish. A redacted excerpt is sufficient.

## Stop condition

Stop after the local verification results have been captured. Do not begin Stage 1, implement recovery, connect to Synapse, or access Umbrel. Review the results and obtain separate approval before any further work.
