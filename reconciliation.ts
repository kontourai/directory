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

export interface RecordSnapshot<Row> {
  /** Ordered identifiers, independently recorded for each set. */
  scope: readonly (string | number)[];
  extent: SourceObservation['extent'];
  /** If the source advertises a count, supply it even when zero. */
  count?: number;
  rows: readonly Row[];
}

type Projection<Row> = (row: Row) => ReconciliationRow;

function scopeKey(parts: RecordSnapshot<unknown>['scope']): string {
  if (!Array.isArray(parts) || !parts.length) return '';
  const values: (string | number)[] = [];
  for (const part of parts) {
    if (typeof part === 'string' ? !part || part.trim() !== part : !Number.isSafeInteger(part)) return '';
    values.push(part);
  }
  return JSON.stringify(values);
}

function complete<Row>(snapshot: RecordSnapshot<Row>) {
  if (snapshot.extent !== 'full' || !Array.isArray(snapshot.rows) ||
      ('count' in snapshot && snapshot.count !== snapshot.rows.length)) return false;
  // Array.map skips holes. An omitted record cannot establish a complete set.
  for (let i = 0; i < snapshot.rows.length; i++) if (!Object.hasOwn(snapshot.rows, i)) return false;
  return true;
}

/** Compare two snapshots of one schema. A historical baseline is allowed.
 * Only prepare an index or project records after both sets pass preflight. */
export function compareSnapshots<Row>(input: {
  expected: RecordSnapshot<Row>;
  capture: (RecordSnapshot<Row> & Pick<SourceObservation, 'observedAt' | 'verifiedAt'>) | null;
  now: number;
  maxAge: number;
  fields: readonly string[];
} & ({ project: Projection<Row> } | {
  prepare: (expected: readonly Row[], observed: readonly Row[]) => Projection<Row>;
})) {
  const { expected, capture, now, maxAge } = input;
  const fields = [...input.fields];
  sourceDelta(fields, null, null);
  const evidence = sourceEvidence(scopeKey(expected.scope), capture && {
    binding: scopeKey(capture.scope), extent: capture.extent,
    observedAt: capture.observedAt, verifiedAt: capture.verifiedAt,
  }, now, maxAge);
  if (!capture || evidence.state !== 'current') return reconcileRecords([], [], { fields, evidence });
  if (!complete(expected) || !complete(capture)) {
    return { state: 'blocked', reason: 'limited', matched: 0, exceptions: [] as RecordException[] } as const;
  }
  const project = 'prepare' in input ? input.prepare(expected.rows, capture.rows) : input.project;
  return reconcileRecords(expected.rows.map(row => project(row)), capture.rows.map(row => project(row)),
    { fields, evidence });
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
