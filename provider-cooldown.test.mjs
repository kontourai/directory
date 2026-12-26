import assert from 'node:assert/strict';
import { test } from 'node:test';
import { providerCooldown, ProviderCooldownError, withSpendingLimit } from './dist/index.js';

const limit = Object.assign(new Error('private upstream details'), { code: 'RATE_LIMITED' });
const refuse = async () => { throw limit; };

test('a rejected call pauses one quota, including parallel callers, without metering skipped work', async () => {
  let at = 100, billed = 0, calls = 0;
  const gate = providerCooldown({ delayMs: 10, clock: () => at });
  const runtime = withSpendingLimit({ invoke: async () => { calls++; throw limit; } }, {
    ledger: { reserve: async () => String(++billed), settle: async (_, usage) => assert.equal(usage.usd, 0) },
    price: { input: 1, output: 1 }, model: 'fixture',
  });
  const call = () => gate.run(() => runtime.invoke({ messages: [] }));
  await assert.rejects(call(), e => e === limit);
  at = 109;
  await Promise.all(Array.from({length: 20}, () => assert.rejects(call(), error => {
    assert.ok(error instanceof ProviderCooldownError);
    assert.equal(error.retryAt, 110);
    assert.doesNotMatch(JSON.stringify(error), /private/);
    return true;
  })));
  assert.equal(calls, 1);
  assert.equal(billed, 1);
  assert.equal(await providerCooldown({ delayMs: 10 }).run(async () => 1), 1);
  at = 110;
  await assert.rejects(call(), e => e === limit);
  at = 119;
  await assert.rejects(call(), ProviderCooldownError);
  assert.equal(calls, 2);
});

test('only one recovery call enters, and an overlapping refusal survives its success', async () => {
  let at = 0;
  const gate = providerCooldown({ delayMs: 10, clock: () => at });
  const late = Promise.withResolvers();
  const pending = gate.run(() => late.promise);
  await assert.rejects(gate.run(refuse), e => e === limit);
  at = 10;
  const hold = Promise.withResolvers();
  const probe = gate.run(() => hold.promise);
  await assert.rejects(gate.run(refuse), ProviderCooldownError);
  late.reject(limit);
  await assert.rejects(pending, e => e === limit);
  hold.resolve(42);
  assert.equal(await probe, 42);
  await assert.rejects(gate.run(refuse), ProviderCooldownError);
  at = 20;
  assert.equal(await gate.run(async () => 7), 7);
  assert.deepEqual(await Promise.all([1,2].map(n => gate.run(async () => n))), [1,2]);
});

test('unrelated errors and prose never trigger a pause, invalid clocks never start a call', async () => {
  for (const delayMs of [-1,0,1.5,NaN]) assert.throws(() => providerCooldown({ delayMs }), RangeError);
  const gate = providerCooldown({ delayMs: 1 });
  await assert.rejects(gate.run(async () => { throw Error('RATE_LIMITED'); }), /RATE_LIMITED/);
  assert.equal(await gate.run(async () => true), true);
  const invalid = providerCooldown({ delayMs: 1, clock: () => Number.MAX_SAFE_INTEGER });
  await assert.rejects(invalid.run(refuse), RangeError);
  const custom = providerCooldown({ delayMs: 10, limited: error => error === 429, clock: () => 1 });
  await assert.rejects(custom.run(async () => { throw 429; }), e => e === 429);
  await assert.rejects(custom.run(refuse), ProviderCooldownError);
});
