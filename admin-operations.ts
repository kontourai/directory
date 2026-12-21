export type WorkSignal = 'failure' | 'overdue' | 'change';
export interface WorkStatus {
  state: 'open' | 'started' | 'scheduled' | 'resolved';
  urgent?: boolean;
  since: number | null;
  /** Counts of affected items in this row. One item may have several signals. */
  signals?: Partial<Record<WorkSignal, number>>;
  tie?: string;
}

/** Supply already-authorized rows. Keep host evidence and CTAs on the original
 * objects. The digest contains counts only, with a separate local target map. */
export function workQueue<T>(rows: readonly T[], describe: (item: T) => WorkStatus) {
  const queue = rows.map(item => ({ item, ...describe(item) }));
  const active = (s: WorkStatus) => s.state === 'open' || s.state === 'started';
  const time = (s: WorkStatus) => Number.isFinite(s.since) ? s.since! : Infinity;
  queue.sort((a,b) => Number(active(b)) - Number(active(a)) ||
    Number(!!b.urgent) - Number(!!a.urgent) || time(a) - time(b) ||
    (a.tie ?? '').localeCompare(b.tie ?? ''));
  const digest = { failure: 0, overdue: 0, change: 0 };
  const targets: Partial<Record<WorkSignal, T>> = {};
  const open: T[] = [];
  for (const row of queue) {
    if (!active(row)) continue;
    open.push(row.item);
    for (const signal of Object.keys(digest) as WorkSignal[]) {
      const n = row.signals?.[signal] ?? 0;
      if (n < 0 || !Number.isSafeInteger(n + digest[signal])) throw new RangeError('Invalid signal count');
      if (n) targets[signal] ??= row.item;
      digest[signal] += n;
    }
  }
  return { ordered: queue.map(r => r.item), open, digest, targets };
}

type Reading = Readonly<Record<string, string | number | boolean | null | undefined>>;
const known = (v: unknown) => typeof v === 'boolean' || Number.isFinite(v) ||
  (typeof v === 'string' && !!v.trim());

/** Compare host-canonicalized, same-subject observations. Never echo values.
 * A missing field is uncertainty, never evidence of removal. */
export function sourceDelta(fields: readonly string[], before: Reading | null, after: Reading | null) {
  const changed: string[] = [], unknown: string[] = [];
  if (!fields.length || new Set(fields).size !== fields.length) throw new RangeError('Invalid fields');
  for (const key of fields) {
    if (typeof key !== 'string' || !key.trim()) throw new RangeError('Invalid field');
    if (!before || !after || !Object.hasOwn(before,key) || !Object.hasOwn(after,key) ||
        !known(before[key]) || !known(after[key])) unknown.push(key);
    else if (before[key] !== after[key]) changed.push(key);
  }
  const state = unknown.length ? 'uncertain' : changed.length ? 'changed' : 'same';
  return { state, changed, unknown } as const;
}

/** A permitted observation may collect fresh evidence. Only complete,
 * identical evidence may reuse a prior check. No publication or approval. */
export function automationPolicy(input: {
  permitted: boolean; held: boolean; complete: boolean; delta: ReturnType<typeof sourceDelta>;
}) {
  const observe = input.permitted === true && input.held === false;
  const reuse = observe && input.complete === true && input.delta.state === 'same' &&
    !input.delta.unknown.length && !input.delta.changed.length;
  return { observe, reuse };
}

/** Events per 100 opportunities. Independent events can exceed 100.
 * Callers must name the denominator and apply their disclosure policy. */
export function outcomeRate(events: number, opportunities: number) {
  if (!Number.isSafeInteger(events) || events < 0 ||
      !Number.isSafeInteger(opportunities) || opportunities < 0) throw new RangeError('Invalid outcome counts');
  return opportunities ? Math.round(100 * events / opportunities) : null;
}
