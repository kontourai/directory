// Fictional exports. Run this example in a fresh install of the release.
import assert from 'node:assert/strict';
import { compareSnapshots, summarizeSnapshots } from '@kontourai/directory';

const clock = { now: 1200, maxAge: 500 };
const expected = {
  scope: ['studio', 'north'], extent: 'full', count: 1,
  rows: [{ slug: 'clay', confirmed: true }],
};
const capture = {
  scope: ['studio', 'north'], extent: 'full', count: 1, observedAt: 1000,
  rows: [{ slug: 'clay', confirmed: false }],
};
const listings = {
  ...clock, expected, capture, fields: ['confirmed'],
  project: row => ({ key: row.slug, values: { confirmed: row.confirmed } }),
};
assert.deepEqual(compareSnapshots(listings).exceptions, [
  { state: 'changed', expected: [0], observed: [0], changed: ['confirmed'], unknown: [] },
]);
assert.equal(compareSnapshots({ ...listings, capture: { ...capture, rows: [] } }).reason, 'limited');

// A second host matches sessions within one provider and season.
// It needs both sets to know whether a label identifies multiple sessions.
const schedule = {
  ...clock, fields: ['fee'],
  expected: { scope: ['workshop', 2027], extent: 'full', rows: [
    { label: 'drawing', hour: 9, fee: 20 }, { label: 'drawing', hour: 14, fee: 25 },
  ] },
  capture: { scope: ['workshop', 2027], extent: 'full', observedAt: 1100, rows: [
    { label: 'drawing', hour: 14, fee: null },
  ] },
  prepare(before, after) {
    const shared = new Set();
    for (const rows of [before, after]) {
      const seen = new Set();
      for (const { label } of rows) {
        if (seen.has(label)) shared.add(label);
        seen.add(label);
      }
    }
    return row => ({
      key: shared.has(row.label) ? JSON.stringify([row.label, row.hour]) : row.label,
      values: { fee: row.fee },
    });
  },
};
assert.deepEqual(compareSnapshots(schedule).exceptions, [
  { state: 'expectedOnly', expected: [0], observed: [] },
  { state: 'uncertain', expected: [1], observed: [0], changed: [], unknown: ['fee'] },
]);
const prior = { ...schedule.capture, scope: ['workshop', 2026] };
assert.equal(compareSnapshots({ ...schedule, capture: prior }).reason, 'changed');
const olderRead = compareSnapshots({ ...listings, expected: { ...expected, observedAt: 1050 } });
assert.equal(olderRead.reason, 'invalid');
const summary = summarizeSnapshots([compareSnapshots(listings), olderRead]);
assert.equal(summary.state, 'incomplete');
assert.equal(summary.exceptions, 1);
console.log('Listing and schedule snapshots passed.');
