export type DeviceTrustState = "red" | "amber" | "green" | "grey";
export type VerificationActivity = { incomingPending: boolean; active: boolean };

export function getDeviceTrustState(
  verifiedStates: Array<boolean | null>,
  requests: VerificationActivity[],
  complete: boolean,
): DeviceTrustState {
  const actionRequired = requests.some((request) => request.incomingPending || request.active);
  if (actionRequired) return "amber";
  if (!complete || verifiedStates.length === 0 || verifiedStates.some((verified) => verified === null)) return "grey";
  if (verifiedStates.some((verified) => verified === false)) return "red";
  return "green";
}
