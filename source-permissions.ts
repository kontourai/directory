/** Pure evaluation of host-reviewed uses. No persistence or legal determinations. */
export type SourceUse = 'collect' | 'publish' | 'redistribute' | 'retain';
interface Review {
  source: string;
  binding: string;
  use: SourceUse;
  reference: string;
  reviewedAt: number;
}
/** Exclusive end for an allowance. A denial requires an explicit replacement. */
export type SourceDecision = Review & (
  { decision: 'allow'; until: number } | { decision: 'deny'; until?: never }
);

/** Only open cases. Holds survive source revisions and have no automatic expiry. */
export interface SourceHold {
  source: string;
  reference: string;
  action: 'pause' | 'suppress' | 'preserve';
  /** Omit for the whole source. Collection pauses always cover the source. */
  item?: string;
}
export interface SourceRequest {
  source: string;
  binding: string;
  use: SourceUse;
  now: number;
  /** Omit for a bulk operation, which must clear every relevant hold. */
  item?: string;
}

const uses = ['collect', 'publish', 'redistribute', 'retain'];
const valid = (key: unknown) => typeof key === 'string' && key.length > 0 && key === key.trim();
const instant = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;
const exact = (row: object, fields: string[]) => Object.keys(row).every(k => fields.includes(k));

export function sourcePermissions(decisions: readonly SourceDecision[], holds: readonly SourceHold[]) {
  if (!Array.isArray(decisions) || !Array.isArray(holds)) throw new TypeError('Expected decisions and open holds');
  const bySource = new Map<string, Map<SourceUse, SourceDecision>>();
  const cases = new Map<string, SourceHold[]>();
  for (const d of decisions) {
    if (!d || !exact(d, ['source','binding','use','decision','reference','reviewedAt','until']) ||
        !valid(d.source) || !valid(d.binding) || !uses.includes(d.use) || !valid(d.reference) ||
        !instant(d.reviewedAt) || !['allow','deny'].includes(d.decision) ||
        (d.decision === 'allow' ? !instant(d.until) || d.until <= d.reviewedAt : d.until !== undefined))
      throw new RangeError('Invalid source decision');
    const group = bySource.get(d.source) ?? new Map<SourceUse, SourceDecision>();
    if (group.has(d.use)) throw new RangeError('Duplicate source decision');
    group.set(d.use, { ...d });
    bySource.set(d.source, group);
  }
  for (const h of holds) {
    if (!h || !exact(h, ['source','reference','action','item']) || !valid(h.source) || !valid(h.reference) ||
        !['pause','suppress','preserve'].includes(h.action) ||
        (h.item !== undefined && (!valid(h.item) || h.action === 'pause')))
      throw new RangeError('Invalid source hold');
    const group = cases.get(h.source) ?? [];
    group.push({ ...h });
    cases.set(h.source, group);
  }

  function check({ source, binding, use, now, item }: SourceRequest) {
    if (!valid(source) || !valid(binding) || !uses.includes(use) || !instant(now) ||
        (item !== undefined && !valid(item))) throw new RangeError('Invalid source request');
    const active = cases.get(source) ?? [];
    const applies = (h: SourceHold) => item === undefined || h.item === undefined || h.item === item;
    const preserve = active.some(h => h.action === 'preserve' && applies(h));
    const held = active.some(h => applies(h) && (h.action === 'pause' && use === 'collect' ||
      h.action === 'suppress' && (use === 'publish' || use === 'redistribute')));
    const d = bySource.get(source)?.get(use);
    const state = held ? 'held' : !d ? 'missing' : d.decision === 'deny' ? 'denied'
      : binding !== d.binding ? 'changed' : now < d.reviewedAt ? 'future'
      : now >= d.until ? 'expired' : 'allowed';
    return { allowed: state === 'allowed', state, preserve } as const;
  }
  return Object.freeze({ check });
}
