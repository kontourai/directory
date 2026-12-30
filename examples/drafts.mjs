// Fictional, local inputs. Both hosts keep their own approval step.
import assert from 'node:assert/strict';
import { createDraftHistory } from '@kontourai/directory/drafts';

const listing = createDraftHistory([{ value: 'Make a kite every morning.', origin: 'suggestion' }]);
listing.feedback(0, 'revise', 'No confirmed hours');
const rewrite = listing.revise(0, { value: 'Build and fly a kite.', origin: 'editor' }, 'Focus on activities');
const family = listing.preview(rewrite);
assert.equal(family.value, 'Build and fly a kite.');
// In the host, show the preview and wait for human review.
family.shortlist('No promise about hours', 'listing-12/source-3');
assert.equal(listing.selection(rewrite, 'listing-12/source-4'), undefined);

const cards = createDraftHistory([
  { value: { prompts: ['The bus stopped for ____.'], answers: ['two ducks'] }, origin: 'writer' },
]);
const play = cards.preview(0);
const pair = play.value.prompts[0].replace('____', play.value.answers[0]);
assert.equal(pair, 'The bus stopped for two ducks.');
play.shortlist('Works aloud', 'edition-7');
assert.deepEqual(cards.selection(0, 'edition-7'), { value: play.value, reason: 'Works aloud' });
