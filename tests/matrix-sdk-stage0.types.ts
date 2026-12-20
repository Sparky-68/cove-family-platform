import type { MatrixClient } from "matrix-js-sdk";

type CryptoApi = NonNullable<ReturnType<MatrixClient["getCrypto"]>>;

type Assert<T extends true> = T;
type HasMethod<T, K extends PropertyKey> =
  K extends keyof T ? true : false;

// Public crypto API availability.
type Checks = [
  Assert<HasMethod<CryptoApi, "bootstrapCrossSigning">>,
  Assert<HasMethod<CryptoApi, "bootstrapSecretStorage">>,
  Assert<HasMethod<CryptoApi, "createRecoveryKeyFromPassphrase">>,
  Assert<HasMethod<CryptoApi, "checkKeyBackupAndEnable">>,
  Assert<HasMethod<CryptoApi, "isKeyBackupTrusted">>,
  Assert<HasMethod<CryptoApi, "loadSessionBackupPrivateKeyFromSecretStorage">>,
  Assert<HasMethod<CryptoApi, "restoreKeyBackup">>,
  Assert<HasMethod<CryptoApi, "requestOwnUserVerification">>,
  Assert<HasMethod<CryptoApi, "requestDeviceVerification">>,
];

// Public method parameter and result types.
type InitOptions =
  NonNullable<Parameters<MatrixClient["initRustCrypto"]>[0]>;

type CrossSigningOptions =
  Parameters<CryptoApi["bootstrapCrossSigning"]>[0];

type SecretStorageOptions =
  Parameters<CryptoApi["bootstrapSecretStorage"]>[0];

type RecoveryKey =
  Awaited<ReturnType<CryptoApi["createRecoveryKeyFromPassphrase"]>>;

type BackupRestoreOptions =
  NonNullable<Parameters<CryptoApi["restoreKeyBackup"]>[0]>;

type BackupRestoreResult =
  Awaited<ReturnType<CryptoApi["restoreKeyBackup"]>>;

type VerificationRequest =
  Awaited<ReturnType<CryptoApi["requestOwnUserVerification"]>>;

type Verifier =
  NonNullable<VerificationRequest["verifier"]>;

type QRCode =
  Awaited<ReturnType<VerificationRequest["generateQRCode"]>>;

type SASCallbacks =
  NonNullable<ReturnType<Verifier["getShowSasCallbacks"]>>;

type QRCallbacks =
  NonNullable<ReturnType<Verifier["getReciprocateQrCodeCallbacks"]>>;

// Compile-time callback assignments. No callbacks are executed.
const authCallback:
  NonNullable<CrossSigningOptions["authUploadDeviceSigningKeys"]> =
  async (makeRequest) => makeRequest(null);

const progressCallback:
  NonNullable<BackupRestoreOptions["progressCallback"]> =
  (progress) => {
    void progress;
  };

const sasConfirm:
  SASCallbacks["confirm"] = async () => {};

const sasMismatch:
  SASCallbacks["mismatch"] = () => {};

const qrConfirm:
  QRCallbacks["confirm"] = () => {};

// Keep referenced types visible to the compiler.
export type Stage0SDKVerification = {
  initOptions: InitOptions;
  crossSigningOptions: CrossSigningOptions;
  secretStorageOptions: SecretStorageOptions;
  recoveryKey: RecoveryKey;
  backupRestoreOptions: BackupRestoreOptions;
  backupRestoreResult: BackupRestoreResult;
  verificationRequest: VerificationRequest;
  verifier: Verifier;
  qrCode: QRCode;
  sasConfirm: typeof sasConfirm;
  sasMismatch: typeof sasMismatch;
  qrConfirm: typeof qrConfirm;
  authCallback: typeof authCallback;
  progressCallback: typeof progressCallback;
};
