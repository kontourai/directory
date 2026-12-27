import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareIdentity, compareSnapshots, summarizeSnapshots, defineMonitor, reconcileRecords, sourceEvidence, workQueue } from '@kontourai/directory';

const read = { binding: 'v1', observedAt: 10, extent: 'full' };
const evidence = sourceEvidence('v1', read, 12, 5);
const row = (key, values = { status: 'active' }) => ({ key, values });
const compare = (expected, observed, fields = ['status']) =>
  reconcileRecords(expected, observed, { fields, evidence });

test('identity is exact, ordering is irrelevant and no rows give no assurance', () => {
  const a = row('__proto__', { active: false, count: 0 });
  const b = row('b', { active: true, count: 7 });
  assert.deepEqual(compare([a,b], [b,a], ['active','count']), { state: 'same', matched: 2, exceptions: [] });
  assert.deepEqual(compare([], []), { state: 'empty', matched: 0, exceptions: [] });
  assert.throws(() => compare([], [], []), RangeError);
  assert.throws(() => compare([a], [], ['x','x']), RangeError);
  assert.deepEqual(compare([row('A')], [row('a')]).exceptions, [
    { state: 'expectedOnly', expected: [0], observed: [] },
    { state: 'observedOnly', expected: [], observed: [0] },
  ]);
});

test('an unusable snapshot raises one source problem without fabricating row changes', () => {
  for (const observation of [null, { ...read, extent: 'limited' }, { ...read, binding: 'v2' },
    { ...read, observedAt: 7 }, { ...read, observedAt: 13 }]) {
    const evidence = sourceEvidence('v1', observation, 12, 5);
    const report = reconcileRecords([row('a'), row('b')], [row('a')], { fields: ['status'], evidence });
    assert.deepEqual(report, { state: 'blocked', reason: evidence.state, matched: 0, exceptions: [] });
  }
});

test('ambiguous keys never select a winner, and unidentified rows never match each other', () => {
  const report = compare([row('x'),row('x'),row('y'),row(null),row(' z')],
    [row('x'),row('y'),row('y'),row(''),row(null)]);
  assert.equal(report.matched, 0);
  assert.deepEqual(report.exceptions.filter(x => x.state === 'ambiguous'), [
    { state: 'ambiguous', expected: [0,1], observed: [0] },
    { state: 'ambiguous', expected: [2], observed: [1,2] },
  ]);
  assert.equal(report.exceptions.filter(x => x.state === 'unidentified').length, 4);
  for (const side of ['expected','observed']) {
    assert.deepEqual(report.exceptions.flatMap(x => x[side]).sort(), [0,1,2,3,4]);
  }
});

test('venue calendar changes stay local and can feed a staff queue', () => {
  const old = row('private-event-id', { starts: '20:00', venue: 'private venue' });
  const next = row(old.key, { ...old.values, starts: '21:00' });
  const report = compare([old], [next], ['starts','venue']);
  assert.deepEqual(report, { state: 'review', matched: 0, exceptions: [
    { state: 'changed', expected: [0], observed: [0], changed: ['starts'], unknown: [] },
  ] });
  const queue = workQueue(report.exceptions, item => ({
    state: 'open', since: 10, signals: { change: Number(item.state === 'changed') },
  }));
  assert.equal(queue.digest.change, 1);
  assert.doesNotMatch(JSON.stringify(queue), /private|20:00|21:00/);
});

test('camp session changes remain visible alongside unknown registration evidence', () => {
  const saved = row('session', { fee: 90, opens: '2027-03-02' });
  for (const opens of [undefined, NaN, null, ' ', Infinity]) {
    const feed = row('session', { fee: 100, opens });
    assert.deepEqual(compare([saved], [feed], ['fee','opens']).exceptions, [
      { state: 'uncertain', expected: [0], observed: [0], changed: ['fee'], unknown: ['opens'] },
    ]);
  }
});

test('registry comparison concerns only the public fields the host selected', () => {
  const existing = row('registry-id', { discipline: 'OT' });
  const release = row(existing.key, { discipline: 'OT', location: 'other' });
  assert.equal(compare([existing], [release], ['discipline']).state, 'same');
  assert.equal(compare([existing], [release], ['discipline','location']).state, 'review');
});

test('a municipal final date alone cannot establish completion', () => {
  const permits = ['Complete','Expired-Closed','Withdrawn'].map((status,i) =>
    row(String(i), { status, hasFinalDate: true }));
  const jobs = permits.map(({key}) => row(key, { status: 'Complete', hasFinalDate: true }));
  const report = compare(jobs, permits, ['status','hasFinalDate']);
  assert.equal(report.matched, 1);
  assert.deepEqual(report.exceptions.map(x => x.changed), [['status'], ['status']]);
});

test('a monitor maps different schemas and checks the current binding before touching rows', () => {
  const fields = ['status'];
  const definition = {
    fields, maxAge: 5,
    expected: job => row(job.permit, { status: 'Complete' }),
    observed: permit => row(permit.id, { status: permit.state }),
  };
  const check = defineMonitor(definition);
  fields[0] = 'unrelated';
  const input = { binding: 'v1', capture: read, now: 12, expected: [{ permit: 'key' }],
    observed: [{ id: 'key', state: 'Complete' }] };
  assert.equal(check(input).state, 'same');
  assert.equal(check({ ...input, binding: 'v2', observed: [null] }).reason, 'changed');
  assert.equal(check({ ...input, now: 15, expected: [null] }).reason, 'stale');
  assert.throws(() => defineMonitor({ ...definition, fields: [] }), RangeError);
  assert.throws(() => defineMonitor({ ...definition, maxAge: -1 }), RangeError);
});

const snapshot = (rows, scope = ['region', 2027]) => ({ scope, rows, extent: 'full', count: rows.length });
function snapshots(rows) {
  return { expected: snapshot(rows), capture: { ...snapshot(rows), observedAt: 10 },
    now: 12, maxAge: 5, fields: ['status'], project: item => item };
}

test('snapshots compare exact ordered scopes without delimiter or type collisions', () => {
  const input = snapshots([row('private-key')]);
  assert.equal(compareSnapshots(input).state, 'same');
  for (const [left, right] of [
    [['a|b', 'c'], ['a', 'b|c']], [['year', 2027], ['year', '2027']],
    [['area', 'release'], ['release', 'area']], [['x'], ['x','y']],
  ]) {
    const result = compareSnapshots({ ...input, expected: { ...input.expected, scope: left },
      capture: { ...input.capture, scope: right } });
    assert.deepEqual(result, { state: 'blocked', reason: 'changed', matched: 0, exceptions: [] });
  }
  for (const scope of [[], [''], [' a'], ['a '], [null], [undefined], [true], [NaN], [3.5],
    [Number.MAX_SAFE_INTEGER + 1], [{}], Array(1), null]) {
    assert.equal(compareSnapshots({ ...input, expected: { ...input.expected, scope },
      capture: { ...input.capture, scope } }).state, 'blocked');
  }
});

test('reject unusable evidence or incomplete sets before preparing, projecting or reading rows', () => {
  const input = snapshots([{ get key() { assert.fail('row read'); } }]);
  const fail = () => assert.fail('premature callback');
  for (const [patch, reason] of [
    [{ capture: null }, 'missing'],
    [{ capture: { ...input.capture, observedAt: 7 } }, 'stale'],
    [{ capture: { ...input.capture, verifiedAt: 9 } }, 'invalid'],
    [{ capture: { ...input.capture, observedAt: 13 } }, 'invalid'],
    [{ capture: { ...input.capture, scope: ['other'] } }, 'changed'],
    ...['expected','capture'].flatMap(side => [{ extent: 'limited' }, { count: 0 }, { count: 2 },
      { count: undefined }, { rows: null }, { rows: Array(1) }].map(change => [{ [side]: { ...input[side], ...change } }, 'limited'])),
  ]) {
    for (const callbacks of [{ project: fail }, { prepare: fail }]) {
      assert.deepEqual(compareSnapshots({ ...input, ...callbacks, ...patch }),
        { state: 'blocked', reason, matched: 0, exceptions: [] });
    }
  }
});

test('one shared index per comparison, including collisions on just one side', () => {
  const a = { name: 'private-label', time: 10, status: 'open' };
  const b = { ...a, time: 12 };
  const { project: _, ...input } = snapshots([a,b]);
  let calls = 0;
  const prepare = (before, after) => {
    calls++;
    const collision = [before, after].some(rows => new Set(rows.map(r => r.name)).size < rows.length);
    return item => row(collision ? JSON.stringify([item.name, item.time]) : item.name, { status: item.status });
  };
  const compare = (before, after) => compareSnapshots({ ...input, expected: snapshot(before),
    capture: { ...snapshot(after), observedAt: 10 }, prepare });
  assert.deepEqual(compare([a,b], [b]).exceptions, [{ state: 'expectedOnly', expected: [0], observed: [] }]);
  assert.deepEqual(compare([a], [b,a]).exceptions, [{ state: 'observedOnly', expected: [], observed: [0] }]);
  assert.equal(compare([a], [b]).state, 'same');
  assert.equal(calls, 3);
});

test('scope, keys and values stay out of output and snapshot results match the existing monitor', () => {
  const source = snapshots([row('private-1'),row('private-2'),row('private-2'),row(null)]);
  const capture = { ...source.capture, rows: [row('private-1', { status: 'secret' }), row('private-3')], count: 2 };
  const result = compareSnapshots({ ...source, capture });
  assert.deepEqual(result, compare(source.expected.rows, capture.rows));
  assert.doesNotMatch(JSON.stringify(result), /private|region|2027|secret/);
  assert.equal(compareSnapshots(snapshots([])).state, 'empty');
  assert.throws(() => compareSnapshots({ ...source, fields: [] }), RangeError);
  assert.throws(() => compareSnapshots({ ...source, maxAge: 0 }), RangeError);
});

test('a fresh capture must not roll a dated baseline backwards', () => {
  const input = snapshots([row('a')]);
  for (const observedAt of [11, 13, -1, 1.5, undefined, null, NaN, Infinity]) {
    const result = compareSnapshots({
      ...input, expected: { ...input.expected, observedAt },
      capture: { ...input.capture, verifiedAt: 12 },
      prepare() { assert.fail('read a reversed or invalid pair'); },
    });
    assert.deepEqual(result, { state: 'blocked', reason: 'invalid', matched: 0, exceptions: [] });
  }
  // Historical baselines do not have to satisfy the capture freshness window.
  for (const observedAt of [0, 10]) {
    assert.equal(compareSnapshots({ ...input, expected: { ...input.expected, observedAt } }).state, 'same');
  }
});

test('a mixed review preserves findings without exposing records or declaring full coverage', () => {
  const pair = snapshots([row('sensitive')]);
  const same = compareSnapshots(pair);
  const review = compareSnapshots({ ...pair, capture: { ...pair.capture, count: 0, rows: [] } });
  const blocked = compareSnapshots({ ...pair, capture: null });
  const empty = compareSnapshots(snapshots([]));
  assert.deepEqual(summarizeSnapshots([same, review, empty, blocked, null]), {
    state: 'incomplete', sources: { same: 1, review: 1, empty: 1, blocked: 2 },
    matched: 1, exceptions: 1,
  });
  for (const reports of [[], Array(1), [empty], [same, null], [review, blocked]]) {
    assert.equal(summarizeSnapshots(reports).state, 'incomplete');
  }
  assert.equal(summarizeSnapshots([same, review]).state, 'review');
  assert.equal(summarizeSnapshots([same]).state, 'same');
});

test('scope-safe identity distinguishes collisions only with complete secondary evidence', () => {
  const a = { title: 'North|workshop', year: 2027, start: 0, end: 12 };
  const b = { ...a, start: 14, end: 16 };
  const current = { ...b };
  const projector = (left, right) => prepareIdentity(left, right,
    r => [r.title, r.year], r => [r.start, r.end]);
  const single = projector([a], [current]);
  assert.equal(single(a), single(current));
  assert.equal(single({ ...a }), null);
  for (const [left, right] of [[[a, b], [current]], [[current], [a, b]]]) {
    const key = projector(left, right);
    assert.equal(key(b), key(current));
    assert.notEqual(key(a), key(current));
    const check = compare(left.map(r => row(key(r))), right.map(r => row(key(r))));
    assert.equal(check.matched, 1);
    assert.equal(check.exceptions.length, 1);
  }
  for (const partial of [null, undefined, '', ' ', NaN]) {
    const missing = { ...a, start: partial };
    const key = projector([missing, b], [current]);
    assert.equal(key(missing), key(current));
    assert.equal(compare([row(key(missing)), row(key(b))], [row(key(current))]).exceptions[0].state, 'ambiguous');
  }
});

test('events with unknown venues remain unidentified and tuple boundaries cannot collide', () => {
  const rows = [['a|b', 'c'], ['a', 'b|c'], ['a', null], ['a', 'b|c']];
  const key = prepareIdentity(rows, [], r => r, () => ['same']);
  assert.notEqual(key(rows[0]), key(rows[1]));
  assert.equal(key(rows[2]), null);
  assert.equal(key(rows[1]), key(rows[3]));
});
