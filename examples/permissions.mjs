import assert from 'node:assert/strict';
import { sourcePermissions } from '@kontourai/directory';

const source = 'market', binding = 'feed-v1', now = 150;
const grants = ['collect', 'publish'].map(use => ({
  source, binding, use, decision: 'allow', reference: 'review-7', reviewedAt: 100, until: 200,
}));
const register = sourcePermissions(grants, [
  { source, action: 'pause', reference: 'case-3' },
  { source, action: 'suppress', item: 'stall-9', reference: 'case-4' },
]);
const check = (use, item) => register.check({ source, binding, use, now, item });
assert.equal(check('collect').state, 'held');
assert.equal(check('publish', 'stall-1').allowed, true);
assert.equal(check('publish', 'stall-9').allowed, false);
assert.equal(check('publish').state, 'held');
assert.equal(check('redistribute', 'stall-1').state, 'missing');
assert.equal(check('retain').allowed, false);
