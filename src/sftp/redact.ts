/**
 * Strip passwords, passphrases, and SSH private key blocks from error strings
 * before surfacing them in UI toasts or logs.
 */
export function redactSecrets(input: unknown, secrets: (string | undefined)[] = []): string {
  let text = input instanceof Error ? input.message : String(input ?? 'Unknown error');
  for (const secret of secrets) {
    if (!secret) continue;
    if (secret.length >= 3 && text.includes(secret)) {
      text = text.split(secret).join('[REDACTED]');
    }
    for (const line of secret.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length >= 16 && text.includes(trimmed)) {
        text = text.split(trimmed).join('[REDACTED]');
      }
    }
  }
  text = text.replace(/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, '[REDACTED KEY]');
  return text;
}
