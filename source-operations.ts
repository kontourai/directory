/** Host-owned policies. No credentials, URLs, records or network access. Times are milliseconds. */
export interface SourcePolicy {
  id: string;
  enabled: boolean;
  uses: readonly string[];
  interval: number;
  cooldown: number;
  maxAge: number;
}

const key = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value === value.trim();
const count = (value: number) => Number.isSafeInteger(value) && value >= 0;

export function sourceRegistry(entries: readonly SourcePolicy[]) {
  const policies = new Map<string, Readonly<SourcePolicy>>();
  for (const entry of entries) {
    if (!key(entry.id) || policies.has(entry.id) || typeof entry.enabled !== 'boolean' ||
        !Array.isArray(entry.uses) || !entry.uses.every(key) || (entry.enabled && !entry.uses.length) ||
        !count(entry.interval) || !entry.interval || !count(entry.cooldown) || !count(entry.maxAge) || !entry.maxAge)
      throw new RangeError('Invalid or duplicate source policy');
    const { id, enabled, interval, cooldown, maxAge } = entry;
    policies.set(id, Object.freeze({ id, enabled, interval, cooldown, maxAge, uses: Object.freeze([...entry.uses]) }));
  }
  return Object.freeze({
    lookup(id: string) { return policies.get(id) ?? null; },
    permits(id: string, use: string) {
      const policy = policies.get(id);
      return !!policy?.enabled && policy.uses.includes(use);
    },
  });
}

/** A read is evidence about one source revision. Verification is a separate host assertion. */
export interface SourceObservation {
  binding: string;
  observedAt: number;
  extent: 'full' | 'limited';
  verifiedAt?: number | null;
}
export function sourceEvidence(binding: string, observation: SourceObservation | null, now: number, maxAge: number) {
  if (!count(now) || !count(maxAge) || !maxAge) throw new RangeError('Invalid evidence window');
  const empty = { observedAt: null, verifiedAt: null };
  if (!observation) return { ...empty, state: 'missing' } as const;
  if (!key(binding) || binding !== observation.binding) return { ...empty, state: 'changed' } as const;
  const { observedAt, verifiedAt = null, extent } = observation;
  if (!count(observedAt) || observedAt > now || !['full','limited'].includes(extent) ||
      (verifiedAt !== null && (!count(verifiedAt) || verifiedAt < observedAt || verifiedAt > now)))
    return { ...empty, state: 'invalid' } as const;
  const state = now - observedAt >= maxAge ? 'stale' : extent === 'limited' ? 'limited' : 'current';
  return { observedAt, verifiedAt: extent === 'full' ? verifiedAt : null, state } as const;
}

/** One primary action per source. Health never grants permission to start a read. */
export function sourceHealth(input: {
  evidence: ReturnType<typeof sourceEvidence>;
  held: boolean;
  review: boolean;
  failed: boolean;
  due: boolean;
  running?: boolean;
  overdue?: boolean;
}) {
  const { evidence } = input;
  const action = input.review ? 'review' : input.held || evidence.state === 'invalid' ? 'inspect'
    : input.running ? 'wait' : input.failed ? 'recover' : input.overdue || evidence.state === 'stale' ? 'refresh'
    : evidence.state !== 'current' ? 'complete' : input.due ? 'scheduled' : 'monitor';
  return { action, attention: !['wait', 'scheduled', 'monitor'].includes(action), evidence } as const;
}

/** Preserve caller priority. A missing price is never free under a finite budget. */
export function sourceBatch<T>(items: readonly T[], options: {
  limit: number;
  id: (item: T) => string;
  eligible: (item: T) => boolean;
  budget?: { remaining: number; units: (item: T) => number | null };
}) {
  const { limit, budget } = options;
  if (!count(limit) || (budget && !count(budget.remaining))) throw new RangeError('Invalid batch limit');
  const selected: T[] = [];
  const seen = new Set<string>();
  let reserved = 0;
  let overBudget = 0;
  for (const item of items) {
    if (selected.length === limit) break;
    if (options.eligible(item) !== true) continue;
    const id = options.id(item);
    if (!key(id) || seen.has(id)) continue;
    seen.add(id);
    if (budget) {
      const units = budget.units(item);
      if (units === null || !count(units) || units > budget.remaining - reserved) { overBudget++; continue; }
      reserved += units;
    }
    selected.push(item);
  }
  return { selected, reserved, overBudget };
}

/** FIFO concurrency within one worker. Cross-process locks remain with the host. */
export function sourceWorkers(concurrency: number) {
  if (!count(concurrency) || !concurrency) throw new RangeError('Invalid concurrency');
  const waiting: (() => void)[] = [];
  let free = concurrency;
  return {
    async run<T>(work: () => Promise<T>): Promise<T> {
      if (free) free--;
      else await new Promise<void>(resolve => waiting.push(resolve));
      try { return await work(); }
      finally {
        const next = waiting.shift();
        if (next) next();
        else free++;
      }
    },
  };
}

/** Call inside the host transaction with the current scoped revision under lock. */
export function sourceDecision<D extends string>(current: { id: string; revision: string } | null,
  submitted: { id: string; revision: string; decision: string },
  context: { actor: string; allowed: readonly D[]; now: number }) {
  if (!current || !key(current.id) || !key(current.revision) || !key(context.actor) || !count(context.now) ||
      current.id !== submitted.id || current.revision !== submitted.revision || !key(submitted.decision)) return null;
  const decision = context.allowed.find(value => value === submitted.decision);
  if (!decision) return null;
  return { id: current.id, revision: current.revision, actor: context.actor, decision, at: context.now } as const;
}
