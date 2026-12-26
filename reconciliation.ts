import { sourceDelta } from './admin-operations.js';
import { sourceEvidence, type SourceObservation } from './source-operations.js';

export interface ReconciliationRow {
  /** Exact identity within the host's authorized scope. Use null if unknown. */
  key: string | null;
  values: Readonly<Record<string, string | number | boolean | null | undefined>>;
}

type Positions = { expected: number[]; observed: number[] };
export type RecordException = Positions & (
  | { state: 'unidentified' | 'ambiguous' | 'expectedOnly' | 'observedOnly' }
  | { state: 'changed' | 'uncertain'; changed: string[]; unknown: string[] }
);

/** Bind the two host schemas once. Supply current scope and capture metadata
 * on every run so a configuration change cannot inherit a previous read. */
export function defineMonitor<Local, External>(definition: {
  fields: readonly string[];
  maxAge: number;
  expected: (row: Local) => ReconciliationRow;
  observed: (row: External) => ReconciliationRow;
}) {
  const { maxAge, expected, observed } = definition;
  const fields = [...definition.fields];
  sourceDelta(fields, null, null);
  if (!Number.isSafeInteger(maxAge) || maxAge <= 0) throw new RangeError('Invalid monitor age');
  return (input: {
    binding: string;
    capture: SourceObservation | null;
    now: number;
    expected: readonly Local[];
    observed: readonly External[];
  }) => {
    const evidence = sourceEvidence(input.binding, input.capture, input.now, maxAge);
    // Skip even the host projections when this snapshot cannot be used.
    const current = evidence.state === 'current';
    return reconcileRecords(current ? input.expected.map(row => expected(row)) : [],
      current ? input.observed.map(row => observed(row)) : [], { fields, evidence });
  };
}

/** Compare two complete, equally scoped sets. Positions refer to the supplied
 * arrays only. No identities, values, inferred deletions or write authority. */
export function reconcileRecords(expected: readonly ReconciliationRow[], observed: readonly ReconciliationRow[],
  options: { fields: readonly string[]; evidence: ReturnType<typeof sourceEvidence> }) {
  const { fields, evidence } = options;
  const exceptions: RecordException[] = [];
  if (evidence.state !== 'current') {
    return { state: 'blocked', reason: evidence.state, matched: 0, exceptions } as const;
  }
  // Validate the field list even when there are no one-to-one pairs.
  sourceDelta(fields, null, null);
  const groups = new Map<string, Positions>();
  function index(rows: readonly ReconciliationRow[], side: keyof Positions) {
    for (const [i, row] of rows.entries()) {
      const key = row?.key;
      if (typeof key !== 'string' || !key || key.trim() !== key) {
        const item: Positions = { expected: [], observed: [] };
        item[side].push(i);
        exceptions.push({ ...item, state: 'unidentified' });
        continue;
      }
      let positions = groups.get(key);
      if (!positions) {
        positions = { expected: [], observed: [] };
        groups.set(key, positions);
      }
      positions[side].push(i);
    }
  }
  index(expected, 'expected');
  index(observed, 'observed');

  let matched = 0;
  for (const positions of groups.values()) {
    const { expected: a, observed: b } = positions;
    if (a.length > 1 || b.length > 1) exceptions.push({ ...positions, state: 'ambiguous' });
    else if (!a.length) exceptions.push({ ...positions, state: 'observedOnly' });
    else if (!b.length) exceptions.push({ ...positions, state: 'expectedOnly' });
    else {
      const { state, changed, unknown } = sourceDelta(fields, expected[a[0]].values, observed[b[0]].values);
      if (state === 'same') matched++;
      else exceptions.push({ ...positions, state, changed, unknown });
    }
  }
  const state = exceptions.length ? 'review' : matched ? 'same' : 'empty';
  return { state, matched, exceptions } as const;
}
