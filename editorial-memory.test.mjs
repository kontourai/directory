import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftHistory, createDraftMemory, summarizeDraftFeedback } from '@kontourai/directory/drafts';

const scope = { product: 'cards', brief: 'outdoors' };

test('a shortlisted game card never opts in to reuse, and each request starts empty', () => {
  const history = createDraftHistory([{ value: { answers: ['two ducks'] }, origin: 'writer' }]);
  const memory = createDraftMemory(scope);
  history.preview(0).shortlist('Playful', 'edition-2');
  assert.ok(history.selection(0, 'edition-2'));
  assert.deepEqual(memory.forRequest(scope), []);
  assert.throws(() => memory.forRequest(scope, ['card-v1']));
  const card = memory.nominate('card-v1');
  const tone = memory.nominate('tone-v2');
  assert.deepEqual(memory.forRequest(scope, [tone, tone]), ['tone-v2']);
  memory.forRequest(scope, [card]).push('injected');
  assert.deepEqual(memory.forRequest(scope, [card, tone]), ['card-v1', 'tone-v2']);
  assert.deepEqual(memory.forRequest(scope), []);
});

test('camp guidance cannot cross briefs, products or sessions, even with a matching key', () => {
  const camp = { product: 'camps', brief: 'outdoors' };
  const memory = createDraftMemory(camp);
  const avoid = memory.nominate('avoid-hours-v2');
  camp.product = 'cards';
  assert.throws(() => memory.forRequest(camp, [avoid]));
  assert.throws(() => memory.forRequest({ product: 'camps', brief: 'outdoors ' }, [avoid]));
  const other = createDraftMemory(scope);
  other.nominate('avoid-hours-v2');
  assert.throws(() => other.forRequest(scope, [avoid]));
  assert.throws(() => createDraftMemory({ ...scope, brief: ' ' }));
  assert.throws(() => createDraftMemory({ ...scope, product: undefined }));
  assert.throws(() => memory.nominate(''));
});

test('withdrawal and invalidation reject stale picks, including after re-nomination', () => {
  const memory = createDraftMemory(scope);
  const card = memory.nominate('card-v1');
  const rule = memory.nominate('rule-v1');
  memory.withdraw(memory.nominate('card-v1'));
  const replacement = memory.nominate('card-v1');
  assert.throws(() => memory.forRequest(scope, [rule, card]));
  assert.deepEqual(memory.forRequest(scope, [replacement, rule]), ['card-v1', 'rule-v1']);
  memory.invalidate();
  for (const handle of [replacement, rule]) assert.throws(() => memory.forRequest(scope, [handle]));
});

const row = { outcome: 'unchanged', reviewMs: 15, corrections: 0, costUsd: 0.125 };

test('counts final outcomes, all review time and spend, and corrections without echoing content', () => {
  const rows = ['unchanged', 'refined', 'pass', 'unsupported', 'other'].map(outcome =>
    ({ ...row, outcome, corrections: outcome === 'refined' ? 2 : 0, reason: 'private', value: 'draft' }));
  assert.deepEqual(summarizeDraftFeedback(rows), {
    counts: { unchanged: 1, refined: 1, pass: 1, unsupported: 1, other: 1 },
    accepted: 2, acceptedPercent: 40, reviewMs: 75, corrections: 2,
    knownCostUsd: 0.625, unknownCosts: 0, costPerAcceptedUsd: 0.3125,
  });
});

test('unknown spend, zero cost, no acceptances and no reviews stay distinct', () => {
  const empty = summarizeDraftFeedback([]);
  assert.equal(empty.acceptedPercent, null);
  assert.equal(empty.costPerAcceptedUsd, null);
  assert.equal(summarizeDraftFeedback([{ ...row, outcome: 'pass' }]).costPerAcceptedUsd, null);
  assert.equal(summarizeDraftFeedback([{ ...row, costUsd: 0 }]).costPerAcceptedUsd, 0);
  const mixed = summarizeDraftFeedback([row, { ...row, outcome: 'pass', costUsd: null }, { ...row, costUsd: undefined }]);
  assert.equal(mixed.knownCostUsd, 0.125);
  assert.equal(mixed.unknownCosts, 2);
  assert.equal(mixed.costPerAcceptedUsd, null);
});

test('refuses free text, inherited keys, invalid measures and overflowing totals', () => {
  for (const outcome of ['private reason', '__proto__', 'constructor', ['pass']])
    assert.throws(() => summarizeDraftFeedback([{ ...row, outcome }]), /Invalid draft outcome/);
  for (const key of ['reviewMs', 'corrections', 'costUsd']) {
    for (const value of [-1, Infinity, NaN, '1', ...(key === 'costUsd' ? [] : [0.5, null])])
      assert.throws(() => summarizeDraftFeedback([{ ...row, [key]: value }]));
    const big = { ...row, [key]: key === 'costUsd' ? Number.MAX_VALUE : Number.MAX_SAFE_INTEGER };
    assert.throws(() => summarizeDraftFeedback([big, big]));
  }
});
