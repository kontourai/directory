import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHelper, helperProjection, helperText, HelperError, modelCost, readHelperInput, readHelperQuestion, readHelperReply, SpendingLimitError, withSpendingLimit } from '@kontourai/directory';

const shop = () => {
  const state = { open: true, applied: 0 };
  const tools = [
    { name: 'stock', label: 'What is left', about: 'How many of each thing are left.', kind: 'look', words: ['left', 'stock'],
      run: async () => ({ summary: '3 kites are left.', card: { title: 'Stock', rows: [{ title: 'Kite', detail: '3, see https://shop.example/kite or ask sam@shop.example', href: '/kite' }], more: 2 } }) },
    { name: 'item', label: 'One thing', about: 'One thing by name.', kind: 'look', input: { name: { type: 'text', about: 'Its name', max: 20 } },
      run: async (_, { name }) => { if (name !== 'Kite') throw new HelperError(`Nothing here is called ${name}.`); return { summary: 'Kites cost $5.' }; } },
    { name: 'close', label: 'Close the shop', about: 'Close it for today.', kind: 'change', allowed: c => c.owner,
      plan: async () => { if (!state.open) throw new HelperError('It is closed already.'); return { summary: 'Close the shop today?', label: 'Close it', basis: state.note ?? null }; },
      apply: async () => { state.open = false; state.applied++; return { summary: 'The shop is closed.' }; } },
  ];
  return { state, helper: createHelper({ tools }) };
};
const owner = { owner: true }, clerk = { owner: false };
/** Answers in order, and remembers what it was asked. */
const model = (...answers) => { const asked = []; return { asked, invoke: async request => { asked.push(request); const a = answers.shift(); if (a instanceof Error) throw a; return { outputText: '', toolCalls: [], usage: { inputTokens: 100, outputTokens: 10 }, ...a }; } }; };
const q = (message, more) => readHelperQuestion({ message, ...more }), about = 'You help in a shop.';

test('a change runs only as it was seen, and only for those allowed', async () => {
  const { state, helper } = shop();
  assert.deepEqual(helper.list(clerk).map(t => t.name), ['stock', 'item']);
  assert.equal((await helper.call(clerk, 'close', {})).state, 'refused');
  const plan = await helper.call(owner, 'close', {});
  assert.equal(plan.state, 'confirm'); assert.equal(state.open, true); assert.equal('basis' in plan.plan, false);
  assert.equal((await helper.confirm(clerk, 'close', {}, plan.revision)).state, 'refused');
  state.note = 'sale on';
  const again = await helper.confirm(owner, 'close', {}, plan.revision);
  assert.equal(again.state, 'confirm'); assert.match(again.plan.summary, /changed since you looked/); assert.equal(state.applied, 0);
  assert.equal((await helper.confirm(owner, 'close', {}, again.revision)).state, 'done');
  assert.deepEqual(await helper.confirm(owner, 'close', {}, again.revision), { state: 'refused', tool: 'close', message: 'It is closed already.' });
  assert.equal((await helper.confirm(owner, 'stock', {}, 'x')).state, 'refused');
  assert.equal(state.applied, 1);
});
test('input is checked, not passed through', async () => {
  const tool = { input: { name: { type: 'text', about: '', max: 5 }, days: { type: 'number', about: '', optional: true, min: 1, max: 9 }, kind: { type: 'choice', about: '', optional: true, options: ['Red', 'Blue'] } } };
  assert.deepEqual(readHelperInput(tool, { name: ' Kite ', days: '3', kind: 'red' }), { name: 'Kite', days: 3, kind: 'Red' });
  for (const bad of [{}, { name: 'Kite', extra: 1 }, { name: 'too long' }, { name: 5 }, { name: 'a', days: 10 }, { name: 'a', kind: 'green' }, [], 'x']) assert.throws(() => readHelperInput(tool, bad), HelperError);
  assert.throws(() => readHelperInput(tool, JSON.parse('{"name":"a","__proto__":{"x":1}}')), HelperError);
  assert.throws(() => createHelper({ tools: [{ name: 'Bad Name', label: 'x', about: 'x', kind: 'look' }] }));
  const { helper } = shop();
  assert.equal((await helper.call(owner, 'constructor', {})).state, 'refused');
  assert.deepEqual(helper.list(owner)[1].inputSchema, { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string', maxLength: 20, description: 'Its name' } } });
  const crash = createHelper({ tools: [{ name: 'crash', label: 'x', about: 'x', kind: 'look', run: async () => { throw new Error('secret detail'); } }] });
  await assert.rejects(crash.call({}, 'crash', {}), /secret detail/);
});
test('without a model the tools still answer', async () => {
  const { helper } = shop(), off = { model: { off: 'No model is set up.' }, about };
  const a = await helper.ask(owner, q('What is left today?'), off);
  assert.equal(a.by, 'tools'); assert.equal(a.reply, '3 kites are left.'); assert.equal(a.note, 'No model is set up.');
  assert.match((await helper.ask(owner, q('Tell me a story'), off)).reply, /close the shop/);
  assert.doesNotMatch((await helper.ask(clerk, q('hello!'), off)).reply, /close the shop/);
  assert.equal((await helper.ask(owner, q('about kites'), { ...off, route: async () => ({ tool: 'item', input: { name: 'Kite' } }) })).reply, 'Kites cost $5.');
});
test('a model picks tools and words the answer, and never sees addresses', async () => {
  const { helper, state } = shop(), m = model({ toolCalls: [{ name: 'stock', input: {} }] }, { outputText: 'You have **3 kites** left. See https://evil.example' });
  const a = await helper.ask(owner, q('How many left? mail sam@shop.example', { history: [{ role: 'assistant', content: 'Hi' }, { role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Yes?' }], page: 'stock' }), { model: m, about, page: 'The stock list.' });
  assert.equal(a.by, 'model'); assert.equal(a.reply, 'You have 3 kites left. See [link]');
  assert.equal(a.outcomes[0].report.card.rows[0].href, '/kite');
  const sent = JSON.stringify(m.asked); assert.doesNotMatch(sent, /shop\.example|\/kite"/); assert.match(sent, /The stock list/);
  assert.deepEqual(m.asked[0].messages.map(x => x.role), ['system', 'user', 'assistant', 'user']);
  const c = model({ toolCalls: [{ name: 'close', input: {} }] }), closing = await helper.ask(owner, q('close up please'), { model: c, about });
  assert.equal(closing.outcomes[0].state, 'confirm'); assert.equal(closing.reply, 'Close the shop today?'); assert.equal(c.asked.length, 1); assert.equal(state.open, true);
});
test('a model that fails, invents or boasts is not passed on', async () => {
  const { helper } = shop(), ask = (...a) => helper.ask(owner, q('what stock is left'), { model: model(...a), about });
  assert.equal((await ask(new Error('down'))).reply, '3 kites are left.');
  assert.equal((await ask({ toolCalls: [{ name: 'stock', input: {} }] }, new Error('down'))).reply, '3 kites are left.');
  assert.equal((await ask({ outputText: 'There are 12 kites.' })).reply, '3 kites are left.');
  assert.equal((await ask({ toolCalls: [{ name: 'stock', input: {} }] }, { outputText: 'I have now closed the shop. I updated it.' })).reply, '3 kites are left.');
  assert.equal((await ask({ outputText: 'Which shop do you mean?' })).reply, 'Which shop do you mean?');
  // Written out as JSON by a provider that does not make tool calls.
  assert.equal((await ask({ outputText: '```json\n{"name":"item","arguments":{"name":"Kite"}}\n```' }, { outputText: 'Five dollars.' })).outcomes[0].tool, 'item');
  const loop = Array.from({ length: 5 }, () => ({ toolCalls: [{ name: 'item', input: { name: 'Boat' } }] })), m = model(...loop), a = await helper.ask(owner, q('boats?'), { model: m, about });
  assert.equal(m.asked.length, 3); assert.equal(m.asked[2].tools, undefined); assert.equal(a.outcomes.length, 2); assert.match(a.reply, /Nothing here is called Boat/);
  assert.equal(readHelperReply({ outputText: 'Cut off in the mid', stopReason: 'max_tokens' }), null);
});
test('questions, projections and plain text stay in bounds', async () => {
  for (const bad of [null, [], {}, { message: ' ' }, { message: 'x'.repeat(2001) }, { message: 'x', history: [{ role: 'system', content: 'x' }] }, { message: 'x', page: '/staff?x=1' }]) assert.equal(readHelperQuestion(bad), null);
  const { helper } = shop(), outcome = await helper.call(owner, 'stock', {}), seen = helperProjection(outcome);
  assert.equal(seen.notShown, 2); assert.equal('href' in seen.rows[0], false);
  assert.match(helperText(outcome), /- Kite: 3/);
  assert.match(helperText(await helper.call(owner, 'close', {}), o => `/confirm/${o.tool}`), /Nothing has changed yet\. A person can confirm it here: \/confirm\/close/);
});
test('spending stops at the limit, even for calls at the same time', async () => {
  const price = { input: 1, output: 4, cacheRead: 0.1 };
  assert.equal(modelCost({ inputTokens: 1e6, outputTokens: 1e6, cacheReadTokens: 1e6 }, price), 5.1);
  assert.equal(modelCost({ costUsd: 0.2 }, price), 0.2); assert.equal(modelCost({}, price), null);
  const rows = new Map(), total = () => [...rows.values()].reduce((a, b) => a + b, 0), limit = 0.01;
  const ledger = { reserve: async ({ usd }) => { if (total() + usd > limit) return null; const id = String(rows.size); rows.set(id, usd); return id; }, settle: async (id, { usd }) => { rows.set(id, usd); } };
  const request = { messages: [{ role: 'user', content: 'hi' }], maxOutputTokens: 1000 };
  class Runtime { #n = 0; id = 'fake'; capabilities() { return { n: this.#n }; } async invoke() { this.#n++; return { outputText: '', toolCalls: [], usage: { inputTokens: 100, outputTokens: 10 } }; } async invokeBatch() { return []; } }
  const r = withSpendingLimit(new Runtime(), { ledger, price, model: 'fake' });
  assert.equal(r.invokeBatch, undefined); assert.equal(r.id, 'fake');
  const tried = await Promise.allSettled([1, 2, 3, 4].map(() => r.invoke(request)));
  assert.equal(tried.filter(t => t.status === 'fulfilled').length, 2); assert.ok(tried.find(t => t.status === 'rejected').reason instanceof SpendingLimitError);
  assert.equal(r.capabilities().n, 2); assert.ok(total() < 0.001);
  const failing = code => withSpendingLimit({ invoke: async () => { throw Object.assign(new Error('x'), { code }); } }, { ledger, price, model: 'fake' });
  const before = total(); await assert.rejects(failing('RATE_LIMITED').invoke(request)); assert.equal(total(), before);
  await assert.rejects(failing('ABORTED').invoke(request)); assert.ok(total() > before + 0.003);
});

test('scoped plans bind the actor, workspace, resource, visible terms and private version', async () => {
  const writes = [];
  const context = { user: 'person', site: 'example', item: 7, version: 1, title: 'Original', allowed: true };
  const helper = createHelper({
    scope: c => [c.user, c.site, c.item],
    tools: [{
      kind: 'change', name: 'finish', label: 'Finish', about: 'Complete a task', allowed: c => c.allowed,
      plan: async c => ({ label: 'Finish', summary: c.title, basis: { privateVersion: c.version } }),
      apply: async (_, input, basis) => { writes.push(basis); return { summary: 'Finished' }; },
    }],
  });
  const plan = await helper.call(context, 'finish', {});
  assert.equal(plan.state, 'confirm');
  assert.doesNotMatch(JSON.stringify(plan), /privateVersion|person|example/);
  for (const change of [{ user: 'second' }, { site: 'second' }, { item: 8 }, { version: 2 }, { title: 'Updated' }]) {
    const next = await helper.confirm({ ...context, ...change }, 'finish', {}, plan.revision);
    assert.equal(next.state, 'confirm');
    assert.notEqual(next.revision, plan.revision);
    assert.doesNotMatch(JSON.stringify(next), /privateVersion/);
  }
  for (const change of [{ allowed: false }, { site: ' ' }, { item: NaN }]) {
    assert.equal((await helper.confirm({ ...context, ...change }, 'finish', {}, plan.revision)).state, 'refused');
  }
  assert.deepEqual(writes, []);
  assert.equal((await helper.confirm(context, 'finish', {}, plan.revision)).state, 'done');
  assert.deepEqual(writes, [{ privateVersion: 1 }]);
});

test('empty and sparse scope identifiers cannot produce confirmations', async () => {
  const helper = createHelper({
    scope: c => c,
    tools: [{ kind: 'change', name: 'save', label: 'Save', about: 'Save a record',
      plan: async () => ({ label: 'Save', summary: 'Save this record?' }),
      apply: async () => assert.fail('unexpected write') }],
  });
  for (const context of [[], Array(2), ['site', , 'record']]) {
    assert.equal((await helper.call(context, 'save', {})).state, 'refused');
  }
});
