/** A group of calls sharing one provider limit. Keep distinct quotas separate. */
export class ProviderCooldownError extends Error {
  readonly code = 'PROVIDER_COOLDOWN';
  constructor(readonly retryAt: number) {
    super('Provider cooling down after a rate limit. Check again later.');
    this.name = 'ProviderCooldownError';
  }
}

/** A process-local gate around a single call, outside metering and any SDK retries.
 * Does not retry, queue, cancel, switch providers, or retain requests or errors. */
export function providerCooldown(options: {
  delayMs: number;
  clock?: () => number;
  limited?: (error: unknown) => boolean;
}) {
  const { delayMs, clock = Date.now, limited = error =>
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'RATE_LIMITED' } = options;
  if (!Number.isSafeInteger(delayMs) || delayMs <= 0) throw new RangeError('Expected a positive delay');
  const now = () => {
    const at = clock();
    if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(at + delayMs))
      throw new RangeError('Invalid cooldown window');
    return at;
  };
  let retryAt: number | null = null;
  let probing = false;
  let generation = 0;
  return Object.freeze({
    async run<T>(invoke: () => Promise<T>): Promise<T> {
      const at = now();
      const probe = retryAt !== null;
      if (retryAt !== null && (at < retryAt || probing)) throw new ProviderCooldownError(retryAt);
      if (probe) probing = true;
      const started = generation;
      try {
        const result = await invoke();
        // An older success cannot undo a newer provider refusal.
        if (probe && generation === started) retryAt = null;
        return result;
      } catch (error) {
        if (limited(error)) {
          retryAt = Math.max(retryAt ?? 0, now() + delayMs);
          generation++;
        }
        throw error;
      } finally {
        if (probe) probing = false;
      }
    },
  });
}
