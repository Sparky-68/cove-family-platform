export type FingerprintedDevice = {
  getFingerprint(): string | undefined;
};

export type ScopedDeviceIdentity = {
  user: string;
  id: string;
  key: string;
};

/** Keep SDK responses scoped to the authenticated account at the UI boundary. */
export function getOwnDeviceIdentities(
  users: ReadonlyMap<string, ReadonlyMap<string, FingerprintedDevice>>,
  currentUserId: string,
  currentDeviceId: string | null,
): ScopedDeviceIdentity[] {
  const ownDevices = users.get(currentUserId);
  if (!ownDevices) return [];

  const identities: ScopedDeviceIdentity[] = [];
  for (const [id, device] of ownDevices) {
    const key = device.getFingerprint();
    if (!key || id === currentDeviceId) continue;
    identities.push({ user: currentUserId, id, key });
  }
  return identities;
}

export function canVerifyOwnDevice(
  currentUserId: string,
  targetUserId: string,
  targetDeviceId: string,
  devices: readonly ScopedDeviceIdentity[],
): boolean {
  return targetUserId === currentUserId && devices.some(
    (device) => device.user === currentUserId && device.id === targetDeviceId,
  );
}

export function isOwnAccountVerificationRequest(
  currentUserId: string,
  otherUserId: string,
): boolean {
  return otherUserId === currentUserId;
}

/** Device-list events only refresh the panel for its authenticated account. */
export function includesOwnDeviceListUpdate(
  updatedUserIds: readonly string[],
  currentUserId: string,
): boolean {
  return updatedUserIds.includes(currentUserId);
}

/** A stale async response may update state only while it owns the latest token. */
export class DeviceListRequestGate {
  private generation = 0;

  begin(): number {
    this.generation += 1;
    return this.generation;
  }

  invalidate(): void {
    this.generation += 1;
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }
}
