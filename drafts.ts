/** In-memory editing for one authorized brief. The host owns access, validation,
 * generation, rendering, evidence, durable review and publication. */
export interface Draft<T> {
  readonly value: T;
  readonly origin: string;
}
export interface DraftVersion<T> extends Draft<T> {
  readonly parent?: number;
  readonly reason?: string;
}
export interface DraftDecision {
  readonly revision: number;
  readonly disposition: 'pass' | 'revise' | 'shortlist';
  readonly reason: string;
}

function required(text: string): string {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Expected nonempty text');
  return text.trim();
}

/** Pass plain data such as text or card sets. Values are copied on entry and
 * exit. Never pass shared memory, capabilities, or live objects. */
export function createDraftHistory<T>(initial: readonly Draft<T>[]) {
  if (!initial.length) throw new Error('Start with at least one draft');
  const versions: DraftVersion<T>[] = Array.from(initial, ({ value, origin }) =>
    ({ value: structuredClone(value), origin: required(origin) }));
  const decisions: DraftDecision[] = [];
  let pending: { decision: DraftDecision; basis: string } | undefined;
  let generation = 0;

  function version(index: number) {
    if (!Number.isInteger(index) || !versions[index]) throw new Error('Unknown revision');
    return versions[index];
  }
  function invalidate() {
    pending = undefined;
    generation++;
  }
  function revise(parent: number, draft: Draft<T>, reason: string) {
    version(parent);
    invalidate();
    return versions.push({ parent, value: structuredClone(draft.value),
      origin: required(draft.origin), reason: required(reason) }) - 1;
  }
  function feedback(revision: number, disposition: 'pass' | 'revise', reason: string) {
    version(revision);
    invalidate();
    if (disposition !== 'pass' && disposition !== 'revise') throw new Error('Unknown feedback');
    decisions.push({ revision, disposition, reason: required(reason) });
  }

  /** Call when starting a preview. A newer preview, edit or decision cancels
   * this attempt, even if asynchronous results arrive in reverse order. */
  function preview(revision: number) {
    invalidate();
    const ticket = generation;
    const draft = version(revision);
    return {
      value: structuredClone(draft.value),
      current: () => ticket === generation,
      /** Only the host can determine whether the person reviewed this preview. */
      shortlist(reason: string, basis: string) {
        if (ticket !== generation) throw new Error('Preview changed');
        invalidate();
        const decision: DraftDecision = { revision, disposition: 'shortlist', reason: required(reason) };
        required(basis);
        pending = { decision, basis };
        decisions.push(decision);
      },
    };
  }

  /** Recompute the host's basis before handoff. A mismatch discards the choice. */
  function selection(revision: number, basis: string) {
    if (!pending) return undefined;
    if (pending.decision.revision !== revision || pending.basis !== basis) {
      invalidate();
      return undefined;
    }
    return { value: structuredClone(version(revision).value), reason: pending.decision.reason };
  }

  return {
    revise, feedback, preview, selection, invalidate,
    get versions(): readonly DraftVersion<T>[] { return structuredClone(versions); },
    get decisions(): readonly DraftDecision[] { return structuredClone(decisions); },
  };
}
