/** Coming in through a company such as Google, straight from the host's own address. The host keeps the accounts. */
import * as oidc from 'openid-client';

/** Someone a company says they are. `sure` means that company runs the mailbox itself, so the address is theirs now. */
export interface Proven { provider: string; subject: string; email: string | null; sure: boolean }
interface Provider {
  id: string; label: string; scope: string; server: oidc.ServerMetadata;
  /** The company signs a statement about the person. Without one, we ask it who they are. */
  signed?: boolean;
  /** It wants our secret in a header. */
  basic?: boolean;
  read(said: Record<string, unknown>): Omit<Proven, 'provider'> | null;
}
const text = (v: unknown) => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 255) : '';
const address = (v: unknown) => typeof v === 'string' && v.length <= 254 ? v.trim().toLowerCase() || null : null;
const person = (id: unknown, email: unknown, sure = false) => text(id) ? { subject: text(id), email: address(email), sure } : null;

/** Each is offered only when its two settings are there. To add one, describe it here. */
const known: readonly Provider[] = [
  { id: 'google', label: 'Google', scope: 'openid email', signed: true,
    server: { issuer: 'https://accounts.google.com', authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth', token_endpoint: 'https://oauth2.googleapis.com/token', jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs' },
    // Google runs gmail.com and the mail of its workplaces. Any other address was only confirmed once, long ago perhaps.
    read: s => person(s.sub, s.email, s.email_verified === true && (!!s.hd || /@gmail\.com$/i.test(String(s.email)))) },
  { id: 'facebook', label: 'Facebook', scope: 'email',
    server: { issuer: 'https://www.facebook.com', authorization_endpoint: 'https://www.facebook.com/v23.0/dialog/oauth', token_endpoint: 'https://graph.facebook.com/v23.0/oauth/access_token', userinfo_endpoint: 'https://graph.facebook.com/v23.0/me?fields=id,email' },
    read: s => person(s.id, s.email) },
  { id: 'discord', label: 'Discord', scope: 'identify email',
    server: { issuer: 'https://discord.com', authorization_endpoint: 'https://discord.com/oauth2/authorize', token_endpoint: 'https://discord.com/api/oauth2/token', userinfo_endpoint: 'https://discord.com/api/users/@me' },
    read: s => person(s.id, s.verified === true ? s.email : null) },
  { id: 'x', label: 'X', scope: 'users.read tweet.read users.email', basic: true,
    server: { issuer: 'https://x.com', authorization_endpoint: 'https://x.com/i/oauth2/authorize', token_endpoint: 'https://api.x.com/2/oauth2/token', userinfo_endpoint: 'https://api.x.com/2/users/me?user.fields=confirmed_email' },
    read: s => { const me = (s.data ?? {}) as Record<string, unknown>; return person(me.id, me.confirmed_email); } },
];
type Env = Partial<Record<string, string>>;
const ours = () => (globalThis as { process?: { env: Env } }).process?.env ?? {};
/** Tests stand in for a company on this computer only. */
const standIn = ({ SIGN_IN_STAND_IN: at }: Env): Provider[] => at && /^http:\/\/127\.0\.0\.1:\d+$/.test(at) ? [{ id: 'example', label: 'Example', scope: 'openid email', server: { issuer: at, authorization_endpoint: `${at}/authorize`, token_endpoint: `${at}/token`, userinfo_endpoint: `${at}/me` }, read: s => person(s.id, s.email, s.sure === true) }] : [];
const settings = (id: string, env: Env) => id === 'example' ? { client: 'example', secret: 'example' } : { client: env[`${id.toUpperCase()}_CLIENT_ID`], secret: env[`${id.toUpperCase()}_CLIENT_SECRET`] };

export const providers = (env: Env = ours()) => [...known, ...standIn(env)].filter(p => { const { client, secret } = settings(p.id, env); return client && secret; }).map(({ id, label }) => ({ id, label }));
export const providerLabel = (id: string) => known.find(p => p.id === id)?.label ?? 'Example';

/** The company sees and signs only this mark of the nonce, never the nonce itself. */
const mark = async (nonce: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce)))].map(b => b.toString(16).padStart(2, '0')).join('');
/** What this browser has to bring back, so that nobody can finish a sign-in someone else started. Keep it in a cookie that scripts cannot read. */
export interface Started { provider: string; state: string; nonce: string; verifier: string }
function setUp(id: string, env: Env, fetcher?: oidc.CustomFetch) {
  const found = providers(env).some(p => p.id === id) ? [...known, ...standIn(env)].find(p => p.id === id) : undefined;
  if (!found) return null;
  const { client, secret } = settings(id, env), config = new oidc.Configuration(found.server, client!, secret, found.basic ? oidc.ClientSecretBasic(secret!) : undefined);
  if (fetcher) config[oidc.customFetch] = fetcher;
  if (id === 'example') oidc.allowInsecureRequests(config);
  return { ...found, config };
}
/** Leaves with nothing but an address, unless `name` asks Google for what they are called too. */
export async function start(id: string, back: string, env: Env = ours(), { name = false } = {}): Promise<{ to: string; started: Started } | null> {
  const p = setUp(id, env); if (!p) return null;
  const started = { provider: id, state: oidc.randomState(), nonce: oidc.randomNonce(), verifier: oidc.randomPKCECodeVerifier() };
  const to = oidc.buildAuthorizationUrl(p.config, { redirect_uri: back, scope: name && id === 'google' ? `${p.scope} profile` : p.scope, state: started.state, code_challenge: await oidc.calculatePKCECodeChallenge(started.verifier), code_challenge_method: 'S256', ...(p.signed ? { nonce: await mark(started.nonce), prompt: 'select_account' } : {}) });
  return { to: to.href, started };
}
/** What the company signed, for a host whose accounts are kept by a service that checks it too. Such a service gets `nonce` as it is, and compares its mark. */
export interface Proof { idToken: string; accessToken: string; nonce: string }
/** Trade what came back for who it is. Null when anything does not add up. Why is not said, here or to the visitor. */
export async function finish(came: URL, s: Started, env: Env = ours(), { fetch: fetcher }: { fetch?: oidc.CustomFetch } = {}): Promise<{ who: Proven; proof: Proof | null } | null> {
  const p = setUp(s.provider, env, fetcher); if (!p) return null;
  try {
    const tokens = await oidc.authorizationCodeGrant(p.config, came, { pkceCodeVerifier: s.verifier, expectedState: s.state, ...(p.signed ? { expectedNonce: await mark(s.nonce), idTokenExpected: true } : {}) });
    let said: Record<string, unknown> | undefined = tokens.claims();
    if (!p.signed) {
      const answer = await oidc.fetchProtectedResource(p.config, tokens.access_token, new URL(p.server.userinfo_endpoint!), 'GET');
      said = answer.ok ? await answer.json() as Record<string, unknown> : undefined;
    }
    const found = said && p.read(said);
    return found ? { who: { provider: p.id, ...found }, proof: p.signed && tokens.id_token ? { idToken: tokens.id_token, accessToken: tokens.access_token, nonce: s.nonce } : null } : null;
  } catch { return null; }
}
