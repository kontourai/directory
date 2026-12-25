import { looksSecret, newSecret, secretHash } from './secrets.js';

export type AgentKeyMade = { ok: true; key: string } | { ok: false; message: string };

/** Keys for the assistants people already use, each working for one person. The host keeps the records and says what
 * a person may do. This makes the key, limits how many there are and never hands a store anything but a hash.
 * Pass `open` to agentEndpoint. */
export function agentKeys<Found>(options: {
  /** Starts every key, such as "gz_", so people and scanners recognize one. */
  prefix: string;
  /** Most keys one person may have in use. */
  most?: number;
  /** How many keys this person has in use. */
  inUse(owner: string): Promise<number>;
  save(key: { hash: string; name: string; owner: string }): Promise<unknown>;
  /** Whose key this is, if it is in use and that person may still sign in. A good place to note when it was last used. */
  find(hash: string): Promise<Found | null>;
}) {
  const most = options.most ?? 10;
  return {
    /** The key is returned once. Show it to the person and forget it. */
    async make(owner: string, name: unknown): Promise<AgentKeyMade> {
      const called = typeof name === 'string' ? name.normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 60).trim() : '';
      if (!called) return { ok: false, message: 'Say which assistant it is for.' };
      if (await options.inUse(owner) >= most) return { ok: false, message: `You can have ${most} keys in use. End one first.` };
      const key = newSecret(options.prefix);
      await options.save({ hash: await secretHash(key), name: called, owner });
      return { ok: true, key };
    },
    async open(key: string): Promise<Found | null> {
      return looksSecret(key, options.prefix) ? options.find(await secretHash(key)) : null;
    },
  };
}

/** What someone runs to connect Claude Code. */
export function connectCommand({ name, address, key }: { name: string; address: string; key: string }): string {
  if (!/^[a-z0-9-]{1,60}$/.test(name) || !/^https?:\/\/[^\s"'`$\\]+$/.test(address) || !/^[\w-]+$/.test(key)) throw new Error('Not safe to paste into a terminal');
  return `claude mcp add --transport http ${name} ${address} --header "Authorization: Bearer ${key}"`;
}
