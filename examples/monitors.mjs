// Run after npm run build. All rows are invented. Each pair of lists has
// already been scoped and authorized by the site that owns it.
import { defineMonitor, workQueue } from '@kontourai/directory';

const day = 86_400_000;
const monitors = [
  {
    name: 'Venue calendar', binding: 'calendar-v1',
    check: defineMonitor({
      maxAge: day, fields: ['starts'],
      expected: show => ({ key: show.eventId, values: { starts: show.localStart } }),
      observed: event => ({ key: event.uid, values: { starts: event.time } }),
    }),
    expected: [{ eventId: 'show-7', localStart: '20:00' }],
    observed: [{ uid: 'show-7', time: '21:00' }],
  },
  {
    name: 'Camp schedule', binding: 'summer-v3',
    check: defineMonitor({
      maxAge: 7 * day, fields: ['start', 'fee'],
      expected: session => ({ key: session.id, values: { start: session.start, fee: session.cents } }),
      observed: offer => ({ key: offer.code, values: { start: offer.firstDay, fee: offer.priceCents } }),
    }),
    expected: [{ id: 'week-2', start: '2027-06-14', cents: 32000 }],
    observed: [{ code: 'week-2', firstDay: '2027-06-14', priceCents: null }],
  },
  {
    // A public register can support a discipline check. Only the clinician
    // can confirm openings, which never enter this comparison.
    name: 'Public register', binding: 'release-v4',
    check: defineMonitor({
      maxAge: 30 * day, fields: ['discipline'],
      expected: profile => ({ key: profile.registryId, values: { discipline: profile.discipline } }),
      observed: entry => ({ key: entry.id, values: { discipline: entry.specialty } }),
    }),
    expected: [{ registryId: 'example', discipline: 'OT' }],
    observed: [{ id: 'example', specialty: 'OT' }],
  },
  {
    // One jurisdiction, filtered to the permit numbers on finished jobs.
    name: 'Permit closeout', binding: 'city-v2',
    check: defineMonitor({
      maxAge: day, fields: ['status'],
      expected: job => ({ key: job.permit, values: { status: 'Complete' } }),
      observed: permit => ({ key: permit.permitnum, values: { status: permit.statuscurrent } }),
    }),
    expected: [{ permit: 'P-1' }, { permit: 'P-2' }],
    observed: [{ permitnum: 'P-1', statuscurrent: 'Complete' },
      { permitnum: 'P-2', statuscurrent: 'Expired-Closed', perm_final_date: 123456789 }],
  },
];

function inspect(monitor, capture, now) {
  const { expected, observed, binding } = monitor;
  const result = monitor.check({ expected, observed, binding, capture, now });
  if (result.state === 'blocked') return { source: monitor.name, check: result.reason };
  const queue = workQueue(result.exceptions, item => ({
    state: 'open', since: capture.observedAt,
    signals: { change: Number('changed' in item && item.changed.length > 0) },
  }));
  return { source: monitor.name, check: result.state, matched: result.matched,
    toReview: queue.open.length, withChanges: queue.digest.change };
}

const now = Date.UTC(2026, 11, 25);
for (const monitor of monitors) {
  // In production, read these from the saved capture independently of today's configuration.
  const capture = { binding: monitor.binding, observedAt: now - 60000, extent: 'full' };
  console.log(inspect(monitor, capture, now));
}
