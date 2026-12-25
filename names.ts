/** Comparison key for names in any script. Case, accents, punctuation and a leading "the" do not matter, and "&" is "and". */
export function nameKey(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the (?=\S)/, '');
}

const pairs = (text: string) => { const out = new Set<string>(); for (let i = 0; i < text.length - 1; i++) out.add(text.slice(i, i + 2)); return out; };
/** How alike two texts are, from 0 to 1, by the pairs of neighboring letters they share (the Dice coefficient).
 * Pass text already made comparable, such as with nameKey. A threshold belongs to the host, which knows its names. */
export function similarity(a: string, b: string): number {
  const x = pairs(a), y = pairs(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const p of x) if (y.has(p)) shared++;
  return 2 * shared / (x.size + y.size);
}

const everyday = new Set(['the', 'and', 'of', 'at', 'a', 'in']);
/** The known name most like this one, when all the telling words of one of them are in the other. Null when there is
 * none worth asking about. `common` lists words that say little here, such as "camp" or "bar". A person still decides. */
export function closestName<T extends { name: string }>(name: string, known: readonly T[], common: readonly string[] = []): T | null {
  const dull = new Set([...everyday, ...common.map(nameKey)]), words = (v: string) => [...new Set(nameKey(v).split(' '))].filter(w => w && !dull.has(w));
  const telling = words(name);
  let best: { score: number; item: T } | null = null;
  if (telling.length) for (const item of known) {
    const theirs = words(item.name), shared = telling.filter(w => theirs.includes(w));
    // One everyday word in common, such as "blue", says little.
    if (!shared.length || shared.length < Math.min(telling.length, theirs.length) || shared.join('').length < 5) continue;
    const score = 2 * shared.length / (telling.length + theirs.length);
    if (score >= .66 && (!best || score > best.score)) best = { score, item };
  }
  return best?.item ?? null;
}
