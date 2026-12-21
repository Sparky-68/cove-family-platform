export function legacyCryptoStoreLockName(origin: string): string;
export function scopedCryptoStoreLockName(origin: string, databasePrefix: string): string;
export function deviceBindingLockName(origin: string, canonicalMatrixUserId: string): string;
export function acquireLegacyCryptoStoreLock(origin?: string): Promise<() => void>;
export function acquireScopedCryptoStoreLock(databasePrefix: string, origin?: string): Promise<() => void>;
export function acquireDeviceBindingLock(canonicalMatrixUserId: string, origin?: string): Promise<() => void>;
