import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { finish, providerLabel, providers, start } from './dist/sign-in.js';

const back = 'https://trucks.example.com/account/with/google/back';
const env = { GOOGLE_CLIENT_ID: 'us', GOOGLE_CLIENT_SECRET: 'hush', DISCORD_CLIENT_ID: 'us', DISCORD_CLIENT_SECRET: 'hush', FACEBOOK_CLIENT_ID: 'half' };
const part = v => Buffer.from(JSON.stringify(v)).toString('base64url'), now = () => Date.now() / 1000 | 0, mark = s => createHash('sha256').update(s).digest('hex');
// The statement is not signed for real: it is read straight from the company over HTTPS.
const google = more => ({ fetch: async () => Response.json({ access_token: 'a', token_type: 'Bearer', expires_in: 60, id_token: `${part({ alg: 'RS256' })}.${part({ iss: 'https://accounts.google.com', aud: 'us', sub: '108', iat: now(), exp: now() + 60, ...more })}.x` }) });

test('a company is offered only when it is set up, and is asked for no more than an address', async () => {
  assert.deepEqual(providers(env).map(p => p.id), ['google', 'discord']); assert.deepEqual(providers({}), []); assert.equal(providerLabel('google'), 'Google');
  assert.deepEqual(providers({ SIGN_IN_STAND_IN: 'https://evil.example' }), []);
  assert.equal(await start('facebook', back, env), null); assert.equal(await start('constructor', back, env), null);
  const { to, started } = await start('google', back, env), q = new URL(to).searchParams;
  assert.equal(new URL(to).origin, 'https://accounts.google.com'); assert.equal(q.get('scope'), 'openid email'); assert.equal(q.get('redirect_uri'), back); assert.equal(q.get('code_challenge_method'), 'S256');
  assert.equal(new URL((await start('google', back, env, { name: true })).to).searchParams.get('scope'), 'openid email profile');
  assert.equal(q.get('nonce'), mark(started.nonce)); for (const secret of [started.verifier, started.nonce, 'hush']) assert(!to.includes(secret));
});

test('it says who someone is only when everything adds up', async () => {
  const { started } = await start('google', back, env), came = (more = '') => new URL(`${back}?code=c&state=${started.state}${more}`);
  const said = (more, url = came()) => finish(url, started, env, google({ nonce: mark(started.nonce), email: 'Ana@Gmail.com', email_verified: true, ...more }));
  const { who, proof } = await said({}); assert.deepEqual(who, { provider: 'google', subject: '108', email: 'ana@gmail.com', sure: true });
  assert.equal(proof.accessToken, 'a'); assert.equal(proof.nonce, started.nonce); assert.equal(proof.idToken.split('.').length, 3);
  // A workplace Google runs is as good as gmail.com. An address Google does not run is not.
  assert.equal((await said({ email: 'ana@work.example', hd: 'work.example' })).who.sure, true); assert.equal((await said({ email: 'ana@home.example' })).who.sure, false); assert.equal((await said({ email_verified: false })).who.sure, false);
  for (const wrong of [{ nonce: 'other' }, { nonce: started.nonce }, { aud: 'someone-else' }, { iss: 'https://evil.example' }, { exp: 1 }]) assert.equal(await said(wrong), null, JSON.stringify(wrong));
  assert.equal(await said({}, new URL(`${back}?code=c&state=other`)), null); assert.equal(await said({}, new URL(`${back}?error=access_denied&state=${started.state}`)), null);
});

test('it asks the company who it is when that sends no statement', async () => {
  const { started } = await start('discord', back, env), at = new URL(`${back}?code=c&state=${started.state}`);
  const answers = (me, status = 200) => finish(at, started, env, { fetch: async url => url.includes('/token') ? Response.json({ access_token: 'a', token_type: 'Bearer' }) : Response.json(me, { status }) });
  assert.deepEqual(await answers({ id: '7', email: 'bo@example.com', verified: true }), { who: { provider: 'discord', subject: '7', email: 'bo@example.com', sure: false }, proof: null });
  assert.equal((await answers({ id: '7', email: 'bo@example.com', verified: false })).who.email, null); assert.equal(await answers({}), null); assert.equal(await answers({ id: '7' }, 401), null);
  // X wraps its answer, and wants the secret in a header.
  const x = { X_CLIENT_ID: 'us', X_CLIENT_SECRET: 'hush' }, go = (await start('x', back, x)).started, sent = [];
  const found = await finish(new URL(`${back}?code=c&state=${go.state}`), go, x, { fetch: async (url, o) => { sent.push(`${new Headers(o.headers).get('authorization')} ${String(o.body ?? '')}`); return url.includes('/token') ? Response.json({ access_token: 'a', token_type: 'Bearer' }) : Response.json({ data: { id: '44', confirmed_email: 'Cy@example.com' } }); } });
  assert.deepEqual(found.who, { provider: 'x', subject: '44', email: 'cy@example.com', sure: false }); assert.match(sent[0], /^Basic /); assert(!sent[0].includes('hush'));
});
