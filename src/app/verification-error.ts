/** Plain-English text for a verification that could not start. */
export function startErrorMessage(error: unknown, user: string): string {
  const message = error instanceof Error ? error.message : String(error);
  // The SDK has no identity for someone until they finish recovery setup.
  if (/unknown user_?id/i.test(message)) {
    const name = user.replace(/^@/, "").split(":")[0];
    return (
      `${name} hasn't created a recovery key yet, so there is nothing to check against. ` +
      `Ask ${name} to open Settings, then Privacy & devices, and create one. Then try again.`
    );
  }
  if (error instanceof Error && message.length < 180) return message;
  return "Could not start SAS verification. No trust was changed.";
}
