import { refreshWindow } from './index.js';

export interface SourceCheckInput {
  now: number;
  allowed: boolean;
  /** The newest attempt for this exact source and configuration. */
  attempt: { at: number; outcome: 'running' | 'failed' | 'complete' | 'partial' } | null;
  /** The newest complete observation, independent of later failed attempts. */
  completed: number | null;
  requested: number | null;
  /** Required for a queued request. */
  requestLifetime?: number;
  /** Required when the newest attempt is still running. */
  runTimeout?: number;
  /** A scheduled event can advance a read once, subject to the same cooldown. */
  opening?: number | null;
  interval: number;
  cooldown: number;
  retry?: { failures: number; delays: readonly number[] };
}

/** Plan a single read. A request can advance timing, never override policy or an active job.
 * The host must still authorize, lock and recheck before starting work. */
export function planSourceCheck(input: SourceCheckInput) {
  const { now, attempt, completed, requested, requestLifetime, runTimeout, interval, cooldown, retry, opening } = input;
  const validTime = (at: number) => Number.isSafeInteger(at) && at >= 0 && at <= now;
  const duration = (ms: number | undefined) => ms !== undefined && Number.isSafeInteger(ms) && ms > 0;
  if (!validTime(now) || !duration(interval) || !Number.isSafeInteger(cooldown) || cooldown < 0
      || ((requested !== null || requestLifetime !== undefined) && !duration(requestLifetime))
      || ((attempt?.outcome === 'running' || runTimeout !== undefined) && !duration(runTimeout))
      || (opening != null && (!Number.isSafeInteger(opening) || opening < 0))
      || (attempt !== null && (!validTime(attempt.at) ||
          !['complete', 'running', 'failed', 'partial'].includes(attempt.outcome)))
      || (requested !== null && !validTime(requested))
      || (completed !== null && (!validTime(completed) || !attempt || completed > attempt.at))
      || (attempt?.outcome === 'complete' && attempt.at !== completed))
    throw new RangeError('Invalid source check history');
  const lastAttempt = attempt?.at ?? null;
  const pending = requested !== null && (lastAttempt === null || requested > lastAttempt)
    && now - requested < requestLifetime!;
  const held = input.allowed !== true;
  const running = attempt?.outcome === 'running';
  const stalled = running && now - attempt.at >= runTimeout!;
  // Filter consumed openings before taking the earlier trigger. Otherwise an
  // old opening would mask a new request.
  const event = opening != null && (lastAttempt === null || opening > lastAttempt) ? opening : null;
  const window = refreshWindow({ now, interval, cooldown, lastAttempt,
    retry: attempt?.outcome === 'failed' ? retry : undefined, hold: held,
    opening: pending ? Math.min(requested, event ?? requested) : event });
  const status = held ? 'held' : running && !stalled ? 'running' : pending ? 'queued'
    : stalled ? 'stalled' : attempt?.outcome === 'failed' ? 'failed'
    : attempt?.outcome === 'partial' ? 'partial' : attempt ? 'complete' : 'new';
  const blocked = held || status === 'running';
  const eligible = lastAttempt === null ? now : lastAttempt + cooldown;
  return {
    status, completed, next: blocked ? null : window.next, due: !blocked && window.due,
    requestAfter: blocked || pending ? null : eligible,
    canRequest: !blocked && !pending && now >= eligible,
  } as const;
}
