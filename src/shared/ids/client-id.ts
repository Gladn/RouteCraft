let fallbackSequence = 0;

export function createClientId(
  prefix = "item",
  cryptoSource: Crypto | null = globalThis.crypto ?? null,
): string {
  if (cryptoSource && typeof cryptoSource.randomUUID === "function") {
    return cryptoSource.randomUUID();
  }

  if (cryptoSource && typeof cryptoSource.getRandomValues === "function") {
    const values = cryptoSource.getRandomValues(new Uint32Array(2));
    return `${prefix}-${values[0].toString(36)}${values[1].toString(36)}`;
  }

  fallbackSequence = (fallbackSequence + 1) % Number.MAX_SAFE_INTEGER;
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${timestamp}-${fallbackSequence.toString(36)}-${random}`;
}
