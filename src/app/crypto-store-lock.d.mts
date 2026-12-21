export function legacyCryptoStoreLockName(origin: string): string;
export function acquireLegacyCryptoStoreLock(origin?: string): Promise<() => void>;
