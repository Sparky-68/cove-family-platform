const USER_LOCALPART_PATTERN = /^[a-z0-9._=-]{1,64}$/;
const SERVER_NAME_PATTERN = /^[a-z0-9.-]{1,253}$/;
const MATRIX_USER_ID_PATTERN = /^@[a-z0-9._=-]{1,64}:[a-z0-9.-]{1,253}$/;

export function canonicalMatrixUserId(user: unknown, serverName: unknown): string | null {
  if (
    typeof user !== "string" ||
    !USER_LOCALPART_PATTERN.test(user) ||
    typeof serverName !== "string" ||
    !SERVER_NAME_PATTERN.test(serverName)
  ) {
    return null;
  }

  const canonical = `@${user}:${serverName}`;
  return MATRIX_USER_ID_PATTERN.test(canonical) ? canonical : null;
}
