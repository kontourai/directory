// Fictional editor actions. Keep the approved material in the host.
import assert from 'node:assert/strict';
import { modelCost } from '@kontourai/directory';
import { createDraftHistory, createDraftMemory, summarizeDraftFeedback } from '@kontourai/directory/drafts';

const game = { product: 'cards', brief: 'rainy-day' };
const cards = createDraftHistory([{ origin: 'writer', value: { prompt: 'I packed ____.', answer: 'a tiny canoe' } }]);
const memory = createDraftMemory(game);
cards.preview(0).shortlist('Reads well', 'pack-3');
assert.ok(cards.selection(0, 'pack-3'));
assert.deepEqual(memory.forRequest(game), []);

// A separate editor action nominates this version. Choose it again for one request.
const catalog = new Map([['card-8-v1', cards.versions[0].value]]);
const example = memory.nominate('card-8-v1');
const picked = [example];
const examples = memory.forRequest(game, picked).map(key => catalog.get(key));
assert.deepEqual(examples, [cards.versions[0].value]);
assert.deepEqual(memory.forRequest(game), []);
memory.withdraw(example);
cards.invalidate();
assert.throws(() => memory.forRequest(game, picked));

const camp = { product: 'camps', brief: 'kite-workshop' };
const guidance = createDraftMemory(camp);
const avoid = guidance.nominate('style-2-v3'); // Host rule about unverified schedules.
assert.deepEqual(guidance.forRequest(camp, [avoid]), ['style-2-v3']);
guidance.invalidate();

const price = { input: 1, output: 4 };
const summary = summarizeDraftFeedback([
  { outcome: 'unsupported', reviewMs: 8000, corrections: 0, costUsd: modelCost({}, price) },
  { outcome: 'refined', reviewMs: 19000, corrections: 1, costUsd: modelCost({ costUsd: 0.02 }, price) },
]);
assert.equal(summary.accepted, 1);
assert.equal(summary.unknownCosts, 1);
assert.equal(summary.costPerAcceptedUsd, null);
