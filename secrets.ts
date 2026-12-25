const plain = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** A code nobody can guess, for a link or a key. Give it to the person once and keep only its hash.
 * A prefix, such as "gz_", helps people and scanners recognize it. */
export function newSecret(prefix = ''): string {
  if (!/^[a-z0-9_]{0,12}$/i.test(prefix)) throw new Error('Invalid prefix');
  return prefix + plain(crypto.getRandomValues(new Uint8Array(32)));
}
/** Whether this could be a code from newSecret, so that anything else needs no lookup. */
export const looksSecret = (value: unknown, prefix = ''): value is string => typeof value === 'string' && value.startsWith(prefix) && /^[\w-]{43}$/.test(value.slice(prefix.length));
/** What to store and look up instead of the code. Only for codes from newSecret: a password needs a slow hash. */
export async function secretHash(secret: string): Promise<string> {
  return plain(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));
}
