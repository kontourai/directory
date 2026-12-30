import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftHistory } from '@kontourai/directory/drafts';

const draft = value => ({ value, origin: 'editor' });
const start = () => createDraftHistory([draft('A'), draft('B')]);

test('sibling rewrites retain their parent, origin and feedback without selecting a winner', () => {
  const h = start();
  h.feedback(0, 'pass', 'Too long');
  h.feedback(1, 'revise', 'Make this concrete');
  const first = h.revise(1, draft('C'), 'Show the activity');
  const second = h.revise(1, { value: 'D', origin: 'assistant' }, 'Try a shorter lead');
  assert.deepEqual([first, second], [2, 3]);
  assert.deepEqual(h.versions[second], { parent: 1, value: 'D', origin: 'assistant', reason: 'Try a shorter lead' });
  assert.equal(h.versions[first].parent, 1);
  assert.deepEqual(h.decisions.map(d => d.disposition), ['pass', 'revise']);
  assert.equal(h.selection(first, 'v1'), undefined);
  h.feedback(second, 'pass', 'Leave it as it was');
  h.feedback(first, 'pass', 'Keep the current one');
  assert.equal(h.selection(first, 'v1'), undefined);
});

test('a delayed result cannot cancel or replace a more recent choice', async () => {
  const h = start();
  const older = h.preview(0);
  const late = Promise.resolve().then(() => older.shortlist('First choice', 'one'));
  const fresh = h.preview(1);
  assert.equal(older.current(), false);
  assert.equal(fresh.current(), true);
  fresh.shortlist('Second choice', 'two');
  await assert.rejects(late, /changed/);
  assert.throws(() => fresh.shortlist('Again', 'two'), /changed/);
  assert.deepEqual(h.selection(1, 'two'), { value: 'B', reason: 'Second choice' });
});

test('a changed record, selection or edit requires a fresh preview even on undo', () => {
  for (const change of [
    h => h.selection(1, 'v1'), h => h.selection(0, 'v1 '), h => h.invalidate(),
    h => h.preview(0), h => h.revise(0, draft('C'), 'Fix'),
    h => h.feedback(0, 'revise', 'Try again'), h => h.feedback(0, 'pass', 'Skip'),
  ]) {
    const h = start();
    h.preview(0).shortlist('Clearer', 'v1');
    change(h);
    assert.equal(h.selection(0, 'v1'), undefined);
    assert.equal(h.decisions[0].reason, 'Clearer');
  }
});

test('structured content and returned records are independent copies', () => {
  const cards = { prompts: ['A'], answers: ['B'] };
  const h = createDraftHistory([draft(cards)]);
  const child = h.revise(0, draft(cards), 'Compare');
  cards.prompts[0] = 'outside';
  h.versions[child].value.answers.push('extra');
  const preview = h.preview(child);
  preview.value.prompts.splice(0);
  preview.shortlist('Readable', 'calendar');
  h.decisions[0].reason = 'other';
  h.selection(child, 'calendar').value.answers.pop();
  assert.deepEqual(h.selection(child, 'calendar'), {
    value: { prompts: ['A'], answers: ['B'] }, reason: 'Readable',
  });
  assert.equal(start().selection(child, 'calendar'), undefined);
});

test('invalid history, decisions and missing review context are refused', () => {
  assert.throws(() => createDraftHistory([]));
  assert.throws(() => createDraftHistory([{ value: 1, origin: ' ' }]));
  const h = start();
  for (const id of [-1, 2, '0', 0.5, null, NaN]) {
    assert.throws(() => h.preview(id), /revision/);
    assert.throws(() => h.revise(id, draft('D'), 'Try again'), /revision/);
  }
  assert.throws(() => h.feedback(0, 'shortlist', 'Skip preview'));
  assert.throws(() => h.revise(0, draft('C'), ' '));
  assert.throws(() => h.preview(0).shortlist('Checked', ' '));
  assert.throws(() => h.preview(0).shortlist('', 'v1'));
  assert.equal(h.decisions.length, 0);
});
