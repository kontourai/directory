import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { agentKeys, closestName, connectCommand, createHelper, formatCost, fromOwnPage, looksSecret, modelPrice, nameKey, newSecret, readJson, readLimited, secretHash, similarity } from '@kontourai/directory';
import { agentEndpoint } from '@kontourai/directory/mcp';

test('names compare by what they say', () => {
  assert.equal(nameKey('  The Café & Bar’s '), 'cafe and bars'); assert.equal(nameKey('Rec. & Parks'), nameKey('rec and parks')); assert.equal(nameKey('The'), 'the');
  assert.equal(similarity('night', 'nacht'), 0.25); assert.equal(similarity('same', 'same'), 1); assert.equal(similarity('a', 'a'), 0); assert.equal(similarity('', 'x'), 0);
  const known = ['Hall of Fame', 'Blue Moon Rising', 'The Hopper Pub'].map(name => ({ name })), hit = n => closestName(n, known, ['pub', 'band'])?.name;
  assert.equal(hit('Hopper Pub & Pizzeria'), 'The Hopper Pub'); assert.equal(hit('Blue Moon Rising Band'), 'Blue Moon Rising');
  for (const other of ['Blue Heron', 'The Band', 'Santa Fe Hall', '']) assert.equal(hit(other), undefined, other);
});
const post = (body, headers = { 'content-type': 'application/json' }) => new Request('https://a.example/x', { method: 'POST', body, headers });
test('a request is ours, is JSON and is not too long, or it is refused with a reason', async () => {
  const from = headers => fromOwnPage(new Request('https://a.example/x', { headers }), 'a.example');
  assert.equal(from({ 'sec-fetch-site': 'same-origin' }), true); assert.equal(from({ 'sec-fetch-site': 'same-site', origin: 'https://a.example' }), false);
  assert.equal(from({ origin: 'https://a.example' }), true); for (const origin of ['https://b.example', 'null', 'x']) assert.equal(from({ origin }), false);
  assert.equal(from({}), false); assert.equal(fromOwnPage(new Request('https://a.example/x', { headers: { origin: 'https://a.example' } }), null), false);
  assert.deepEqual(await readJson(post('{"a":1}', { 'content-type': 'Application/JSON; charset=utf-8' }), 10), { ok: true, body: { a: 1 } });
  for (const [request, status] of [[post('{}', { 'content-type': 'text/plain' }), 415], [post('{}', { 'content-type': 'application/jsonx' }), 415], [post('{"a":12345}'), 413], [post('{'), 400], [post(''), 400]]) assert.equal((await readJson(request, 10)).status, status);
  // Bytes are counted, not letters, and a body cut anywhere is read whole.
  assert.equal(await readLimited(post('ééé'), 5), null); assert.equal(await readLimited(post('ééé'), 6), 'ééé');
});
test('codes are long, recognizable and kept only as a hash', async () => {
  const a = newSecret('gz_'); assert.match(a, /^gz_[\w-]{43}$/); assert.notEqual(a, newSecret('gz_')); assert.equal(looksSecret(a, 'gz_'), true);
  for (const bad of [a.slice(1), `${a}x`, null, 'gz_']) assert.equal(looksSecret(bad, 'gz_'), false);
  // The same as Node's own, so hashes stored before this still match.
  assert.equal(await secretHash(a), createHash('sha256').update(a).digest('base64url')); assert.throws(() => newSecret('bad prefix'));
});
test('prices are only for models we looked up', () => {
  assert.deepEqual(modelPrice(' GLM-5.2 '), { input: 1.4, output: 4.4, cacheRead: 0.26 }); for (const none of ['constructor', 'glm-9', '', null, undefined]) assert.equal(modelPrice(none), null);
  assert.deepEqual([0, -1, NaN, 0.016, 0.0999, 0.42, 12.4, 1234.5].map(formatCost), ['$0', '$0', '$0', '1.6¢', '10¢', '42¢', '$12.40', '$1,234.50']);
});
test('an outside assistant can look and prepare, with a key and within its limits', async () => {
  let shut = 0, calls = 0; const helper = createHelper({ tools: [
    { name: 'stock', label: 'Stock', about: 'What is left.', kind: 'look', run: async c => ({ summary: `3 left for ${c.who}.` }) },
    { name: 'close', label: 'Close', about: 'Close up.', kind: 'change', input: { day: { type: 'text', about: 'Which day' } }, plan: async (_, { day }) => ({ summary: `Close on ${day}?`, label: 'Close it' }), apply: async () => { shut++; return { summary: 'Closed.' }; } }] });
  const serve = agentEndpoint({ name: 'shop', title: 'Shop', helper, open: async key => key === 'good' ? { id: 'k', context: { who: 'Kay' } } : null, allow: async () => ++calls < 6, confirmAt: async (o, r) => `${new URL(r.url).origin}/confirm?day=${o.input.day}` });
  const ask = async (method, params = {}, key = 'good', body) => serve(new Request('https://shop.example/mcp', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: body ?? JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
  const refused = await ask('tools/list', {}, 'bad'); assert.equal(refused.status, 401); assert.equal(refused.headers.get('www-authenticate'), 'Bearer');
  assert.equal((await (await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).json()).result.serverInfo.name, 'shop');
  const { tools } = (await (await ask('tools/list')).json()).result; assert.deepEqual(tools.map(t => t.name), ['stock', 'close']); assert.match(tools[1].description, /a person confirms it/); assert.deepEqual(tools[1].inputSchema.required, ['day']);
  const said = async (name, args) => (await (await ask('tools/call', { name, arguments: args })).json()).result;
  assert.equal((await said('stock', {})).content[0].text, '3 left for Kay.');
  assert.match((await said('close', { day: 'Monday' })).content[0].text, /Close on Monday\?\nNothing has changed yet\. A person can confirm it here: https:\/\/shop\.example\/confirm\?day=Monday/); assert.equal(shut, 0);
  assert.equal((await ask('', {}, 'good', '[]')).status, 400);
  assert.equal((await ask('tools/list')).status, 429);
});
test('a person can make and use keys, and only their hash is kept', async () => {
  const kept = [], keys = agentKeys({ prefix: 'sh_', most: 2, inUse: async owner => kept.filter(k => k.owner === owner).length, save: async k => kept.push(k), find: async hash => kept.find(k => k.hash === hash)?.owner ?? null });
  const made = await keys.make('kay', ' Claude\u0000\n on my laptop '); assert.equal(made.ok, true); assert.match(made.key, /^sh_[\w-]{43}$/);
  assert.equal(kept[0].name, 'Claude on my laptop'); assert.equal(JSON.stringify(kept).includes(made.key), false);
  assert.equal(await keys.open(made.key), 'kay'); for (const bad of [`${made.key}x`, made.key.slice(3), kept[0].hash, '']) assert.equal(await keys.open(bad), null);
  for (const empty of ['', '  ', null, 4]) assert.deepEqual(await keys.make('kay', empty), { ok: false, message: 'Say which assistant it is for.' });
  await keys.make('kay', 'Two'); assert.equal((await keys.make('kay', 'Three')).ok, false); assert.equal((await keys.make('lee', 'One')).ok, true); assert.equal(kept.length, 3);
  assert.equal(connectCommand({ name: 'shop', address: 'https://shop.example/mcp', key: 'sh_a' }), 'claude mcp add --transport http shop https://shop.example/mcp --header "Authorization: Bearer sh_a"');
  for (const bad of [{ name: 'a; b' }, { address: 'https://a.example/$(x)' }, { key: 'a"b' }]) assert.throws(() => connectCommand({ name: 'shop', address: 'https://a.example', key: 'k', ...bad }));
});
