import { refreshWindow } from './index.js';

export interface SourceCheckInput {
  now: number;
  allowed: boolean;
  /** The newest attempt for this exact source and configuration. */
  attempt: { at: number; outcome: 'running' | 'failed' | 'complete' | 'partial' } | null;
  /** The newest complete observation, independent of later failed attempts. */
  completed: number | null;
  requested: number | null;
  requestLifetime: number;
  runTimeout: number;
  interval: number;
  cooldown: number;
  retry?: { failures: number; delays: readonly number[] };
}

/** Plan a single read. A request can advance timing, never override policy or an active job.
 * The host must still authorize, lock and recheck before starting work. */
export function planSourceCheck(input: SourceCheckInput) {
  const { now, attempt, completed, requested, requestLifetime, runTimeout, interval, cooldown, retry } = input;
  const validTime = (at: number) => Number.isSafeInteger(at) && at >= 0 && at <= now;
  if (!validTime(now) || ![interval, requestLifetime, runTimeout, cooldown].every(Number.isSafeInteger)
      || requestLifetime <= 0 || runTimeout <= 0 || interval <= 0 || cooldown < 0
      || (attempt !== null && (!validTime(attempt.at) ||
          !['complete', 'running', 'failed', 'partial'].includes(attempt.outcome)))
      || (requested !== null && !validTime(requested))
      || (completed !== null && (!validTime(completed) || !attempt || completed > attempt.at))
      || (attempt?.outcome === 'complete' && attempt.at !== completed))
    throw new RangeError('Invalid source check history');
  const lastAttempt = attempt?.at ?? null;
  const pending = requested !== null && (lastAttempt === null || requested > lastAttempt)
    && now - requested < requestLifetime;
  const held = input.allowed !== true;
  const running = attempt?.outcome === 'running';
  const stalled = running && now - attempt.at >= runTimeout;
  const window = refreshWindow({ now, interval, cooldown, lastAttempt,
    retry: attempt?.outcome === 'failed' ? retry : undefined, hold: held,
    opening: pending ? requested : null });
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
