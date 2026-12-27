/** Host applications supply their own records, eligibility and persistence. */
export type Area = { slug: string; name: string; cities: readonly string[] };
export type Directory = {
  brand: string;
  origin: string;
  region: string;
  item: string;
  items: string;
  areas: readonly Area[];
};

export function validSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export function defineDirectory(config: Directory) {
  const { origin } = config;
  if (new URL(origin).origin !== origin || !origin.startsWith('https://')) throw new Error('Use an HTTPS origin');
  if (![config.brand, config.item, config.items, config.region].every(s => s.trim()))
    throw new Error('Missing directory labels');
  const bySlug = new Map(config.areas.map(area => [area.slug, area]));
  if (bySlug.size !== config.areas.length || config.areas.some(a => !a.name.trim() || !validSlug(a.slug)))
    throw new Error('Invalid or duplicate directory area');

  function canonical(path: string) {
    const url = new URL(path, origin);
    if (!path.startsWith('/') || url.origin !== origin || url.username || url.password)
      throw new Error('Expected a local directory path');
    return url.href;
  }

  return {
    ...config,
    canonical,
    name: (slug: string) => bySlug.get(slug)?.name ?? slug,
    includes: (slug: string, city: string) =>
      !!city.trim() && !!bySlug.get(slug)?.cities.some(c => normalize(c) === normalize(city)),
    countLabel: (count: number) => count + ' ' + (count === 1 ? config.item : config.items),
    options: (existing: string[] = []) => [...new Set([...bySlug.keys(), ...existing])],
    // Host selects and orders public records. Project only the two public fields.
    itemList: (rows: readonly { name: string; path: string }[]) => ({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      numberOfItems: rows.length,
      itemListElement: rows.map(({ name, path }, i) => ({
        '@type': 'ListItem', position: i + 1, name, url: canonical(path),
      })),
    }),
  };
}

/** Preserve unrestricted access only for a caller already granted it.
 * An empty assignment or an out-of-scope selection grants no rows. */
export function selectedScope(allowed: readonly string[] | undefined, selected?: string) {
  if (!selected) return allowed ? [...allowed] : undefined;
  return !allowed || allowed.includes(selected) ? [selected] : [];
}

/** Compare stable identities, so reorderings and edits never create a
 * second notification. Pass only visible items matching this search. */
export function matchChanges<T>(matches: readonly T[], id: (item: T) => string, acknowledged: readonly string[]) {
  const seen = new Set(acknowledged);
  const current = new Map(matches.map(item => [id(item), item]));
  const added = [...current].filter(([key]) => !seen.has(key)).map(([, item]) => item);
  return { added, all: [...current.values()], ids: [...current.keys()] };
}

/** Persist only explicitly offered values. */
export type Facets = Record<string, readonly (string | number)[]>;
export function parseSelection<F extends Facets>(facets: F, input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const entries = Object.entries(input);
  for (const [key, value] of entries) {
    if (!Object.hasOwn(facets, key) || !facets[key].includes(value)) return null;
  }
  return Object.fromEntries(entries) as Partial<{ [K in keyof F]: F[K][number] }>;
}

export type AreaSummary = { communitySlug: string; displayName: string; cities?: string[]; count: number };

/** Search actual venues. Configured coverage alone cannot promise a result. */
export function areaCards(areas: readonly AreaSummary[], query: string, limit = 4) {
  const term = normalize(query);
  const hits = (text: string) => normalize(text).includes(term);
  return areas.flatMap(area => {
    const cities = area.cities ?? [];
    if (area.count < 1 || (!hits(area.displayName) && !cities.some(hits))) return [];
    const visible = [...cities].sort((a, b) => Number(hits(b)) - Number(hits(a))).slice(0, limit);
    return [{ ...area, visible, remaining: cities.length - visible.length }];
  });
}

/** Return offered slots selected by every participant, in calendar order.
 * Missing availability never counts as agreement. */
export function sharedSlots<T extends string>(slots: readonly T[], selections: readonly (readonly T[])[]) {
  if (!selections.length) return [];
  const choices = selections.map(selection => new Set(selection));
  return [...new Set(slots)].filter(slot => choices.every(selection => selection.has(slot)));
}

export type Window = { start: number; end: number };
const valid = (window: Window) =>
  Number.isFinite(window.start) && Number.isFinite(window.end) && window.start < window.end;

/** Compare half-open intervals in one caller-supplied unit and time zone.
 * An invalid or missing interval cannot establish coverage. */
export function coverage(required: Window, offered: readonly (Window | null)[]) {
  if (!valid(required)) throw new RangeError('Invalid required window');
  let cursor = required.start;
  let partial = false;
  for (const window of offered.filter((w): w is Window => !!w && valid(w)).sort((a,b) => a.start-b.start)) {
    if (window.start >= required.end || window.end <= required.start) continue;
    partial = true;
    if (window.start > cursor) break;
    cursor = Math.max(cursor, window.end);
    if (cursor >= required.end) return 'full';
  }
  if (offered.some(w => !w || !valid(w))) return 'unknown';
  return partial ? 'partial' : 'none';
}

/** Find the least expensive non-overlapping combination covering a small
 * set of required slots. Callers filter eligibility and other conflicts.
 * Costs are non-negative integer minor units. Ties prefer fewer bookings. */
export function leastCostCover<T>(required: readonly string[], choices: readonly T[],
  slots: (item: T) => readonly string[], cost: (item: T) => number | null) {
  const keys = [...new Set(required)];
  if (keys.length > 12) throw new RangeError('At most 12 slots');
  type Solution = { cost: number; items: T[] };
  const best = new Map<number,Solution>([[0, {cost:0,items:[]}]]);
  for (const item of choices) {
    const price = cost(item);
    if (price === null || !Number.isSafeInteger(price) || price < 0) continue;
    const offered = new Set(slots(item));
    const mask = keys.reduce((n,key,i) => offered.has(key) ? n | (1 << i) : n, 0);
    if (!mask) continue;
    for (const [used, prior] of best) {
      if (used & mask) continue;
      const next = prior.cost + price;
      if (!Number.isSafeInteger(next)) continue;
      const current = best.get(used | mask);
      if (!current || current.cost > next || (current.cost === next && current.items.length > prior.items.length + 1))
        best.set(used | mask, {cost:next,items:[...prior.items,item]});
    }
  }
  return best.get((1 << keys.length)-1) ?? null;
}

/** Independent health criteria over the same population. Empty sets have
 * no score. A complete record meets every criterion. */
export function readiness<T>(rows: readonly T[], criteria: Record<string,(row:T)=>boolean>) {
  const checks = Object.entries(criteria);
  if (!checks.length) throw new RangeError('Missing criteria');
  const missing: Record<string,number> = Object.fromEntries(checks.map(([key])=>[key,0]));
  let complete = 0;
  for (const row of rows) {
    let ready = true;
    for (const [key, passes] of checks) {
      if (!passes(row)) { missing[key]++; ready = false; }
    }
    if (ready) complete++;
  }
  return { total:rows.length, complete, missing, percent:rows.length ? Math.round(100*complete/rows.length) : null };
}

/** Scope the evidence to the rows being displayed. A failed refresh is
 * separate from a positive dispute about the published information. */
export function evidenceCoverage<T>(rows: readonly T[], checked: (row: T) => boolean,
  flags: { verified?: boolean; disputed?: boolean } = {}) {
  const total = rows.length;
  const covered = rows.filter(checked).length;
  const status = flags.disputed ? 'review' : !total ? 'pending' : flags.verified ? 'verified'
    : covered === total ? 'checked' : covered ? 'partial' : 'unconfirmed';
  return { total, covered, status } as const;
}

/** All times are epoch milliseconds. Retry transient failures only on the supplied
 * attempts. Cooldowns and holds always apply. A newly opened window can advance
 * a refresh, but only once and never through a hold. */
export function refreshWindow(input: {
  now: number; lastAttempt: number | null; interval: number;
  hold?: boolean; opening?: number | null; cooldown?: number;
  /** Count only consecutive transient failures for this exact source, starting at one. */
  retry?: { failures: number; delays: readonly number[] };
}) {
  const { now, lastAttempt, interval, hold, opening, cooldown = 0 } = input;
  if (![now, lastAttempt ?? now, interval, opening ?? now, cooldown].every(Number.isFinite)
      || interval <= 0 || cooldown < 0) throw new RangeError('Invalid refresh timing');
  const { retry } = input;
  if (retry && (!Number.isSafeInteger(retry.failures) || retry.failures < 0 ||
      retry.delays.some(delay => !Number.isFinite(delay) || delay <= 0))) {
    throw new RangeError('Invalid retry timing');
  }
  if (hold) return { due: false, next: null };
  const delay = retry && retry.failures > 0 ? retry.delays[retry.failures - 1] : undefined;
  const normal = lastAttempt === null ? now : lastAttempt + Math.min(interval, delay ?? interval);
  const event = opening != null && (lastAttempt === null || lastAttempt < opening)
    ? opening : Infinity;
  const next = Math.max(Math.min(event, normal), lastAttempt === null ? now : lastAttempt + cooldown);
  return { due: next <= now, next };
}

/** Public leads for a reviewer. Never carry query strings, credentials,
 * nonstandard ports or arbitrary third-party hosts into a directory. */
export function reviewLink(base: string, href: string, externalHosts: readonly string[] = []) {
  try {
    const source = new URL(base);
    const url = new URL(href, source);
    if (url.href.length > 1500 || url.search || url.username || url.password || url.port ||
        !['http:', 'https:'].includes(url.protocol) ||
        (url.origin !== source.origin && (url.protocol !== 'https:' || !externalHosts.includes(url.hostname)))) return null;
    url.hash = '';
    source.hash = '';
    return url.href === source.href ? null : url.href;
  } catch { return null; }
}

/** Canonical multi-select filters for bookmarks, follows and URLs. Unknown
 * choices invalidate the whole input. Empty input must be expressed by
 * omitting the facet so a malformed subscription can never become "all". */
export function selectedValues<T extends string>(offered: readonly T[], input: unknown): T[] | null {
  if (!Array.isArray(input) || !input.length || input.length > offered.length) return null;
  const keys = new Set<string>();
  for (const value of input) {
    if (typeof value !== 'string' || !normalize(value)) return null;
    keys.add(normalize(value));
  }
  const result: T[] = [];
  for (const choice of offered) if (keys.delete(normalize(choice))) result.push(choice);
  return keys.size ? null : result;
}

/** Match actual venues across overlapping regions. Search only public records
 * supplied by the host. Editorial ownership and authorization are independent. */
export function venueMatcher(areas: readonly Area[], selection: {
  areas?: readonly string[]; cities?: readonly string[];
}) {
  const regions = new Set(selection.areas);
  const names = new Set((selection.cities ?? []).map(normalize).filter(Boolean));
  for (const area of areas) {
    if (regions.has(area.slug)) for (const city of area.cities) if (normalize(city)) names.add(normalize(city));
  }
  const unrestricted = selection.areas === undefined && selection.cities === undefined;
  return (city?: string | null) => unrestricted || (!!city && names.has(normalize(city)));
}

/** Summarize one participant's selections. Amounts use integer minor units.
 * Callers decide eligibility, date boundaries and whether two choices conflict. */
export function planOverview<T>(slots: readonly string[], selections: readonly T[], rules: {
  id: (item:T)=>string;
  covers: (item:T,slot:string)=>boolean;
  conflicts: (left:T,right:T)=>boolean;
  cost: (item:T)=>number|null;
}) {
  const distinct = [...new Map(selections.map(item=>[rules.id(item),item])).values()];
  const conflicts = new Set<string>();
  let subtotal = 0, unpriced = 0;
  for (const [i,item] of distinct.entries()) {
    const cost = rules.cost(item);
    if (cost === null || !Number.isSafeInteger(cost) || cost < 0) unpriced++;
    else {
      subtotal += cost;
      if (!Number.isSafeInteger(subtotal)) throw new RangeError('Total exceeds safe precision');
    }
    for (let j=0;j<i;j++) {
      if (rules.conflicts(item,distinct[j])) {
        conflicts.add(rules.id(item));
        conflicts.add(rules.id(distinct[j]));
      }
    }
  }
  const gaps = [...new Set(slots)].filter(slot=>!distinct.some(item=>rules.covers(item,slot)));
  return { count:distinct.length, conflicts, subtotal, unpriced, gaps };
}

/** Return the criteria that match, conflict or need confirmation without
 * treating an absent observation as a match. Ignore disabled criteria. */
export function explainFit<K extends string>(criteria: Record<K, boolean|null|undefined>) {
  const matched:K[]=[], missing:K[]=[], mismatched:K[]=[];
  for (const key of Object.keys(criteria) as K[]) {
    const result = criteria[key];
    if (result === undefined) continue;
    (result === null ? missing : result ? matched : mismatched).push(key);
  }
  return { matched, missing, mismatched, fits:matched.length>0 && !missing.length && !mismatched.length };
}

/** Decide whether a targeted observation can coexist with editorial work.
 * Callers supply canonical field names and identify fields affecting identity.
 * Empty or malformed pending reviews are never assumed safe. */
export function canObserveFields(fields: readonly string[], reviews: readonly (readonly string[])[],
  identity: readonly string[] = []) {
  if (!fields.length || [...fields, ...identity].some(k => !k.trim())) return false;
  const protectedKeys = new Set([...fields, ...identity]);
  return reviews.every(keys => keys.length > 0 &&
    keys.every(k => !!k.trim() && !protectedKeys.has(k)));
}

/** A provider announcement replaces the ordinary check time once. Holds win.
 * An attempt at or after the announcement consumes it. */
export function announcedRefresh(input: Parameters<typeof refreshWindow>[0] & { revisit?: number | null }) {
  const regular = refreshWindow(input);
  const { now, revisit, hold, lastAttempt, cooldown = 0 } = input;
  if (revisit == null) return { ...regular, announced: false };
  if (!Number.isFinite(revisit)) throw new RangeError('Invalid announcement');
  if (hold || (lastAttempt != null && lastAttempt >= revisit)) return { ...regular, announced: false };
  const next = Math.max(revisit, lastAttempt == null ? revisit : lastAttempt + cooldown);
  return { next, due: now >= next, announced: true };
}

/** Exclude checkout and gift-card destinations even when a booking service
 * nests them under a public calendar. This is a relevance filter. Each
 * integration must still enforce its own origin, path and transport policy. */
export function transactionPath(path: string) {
  try {
    return /(?:^|[^a-z0-9])(?:gift[ _-]?(?:cards?|certificates?)|checkout|cart|payments?|purchases?|donat(?:e|ions?))(?:[^a-z0-9]|$)/i.test(decodeURIComponent(path));
  } catch { return true; }
}

/** Keep discovery bounded and deterministic. Only the host can decide which
 * external origins and paths are safe to request. Revalidate at fetch time. */
export function discoveryLinks(base: string, candidates: Iterable<{ href: string; rank: number }>,
  options: { limit: number; externalHosts?: readonly string[]; visited?: Iterable<string> }) {
  if (!Number.isSafeInteger(options.limit) || options.limit < 0) throw new RangeError('Invalid link limit');
  // Treat a trailing slash and fragment as aliases for discovery only.
  const key = (url:string) => url.split('#')[0].replace(/\/$/, '');
  const visited = new Set([base, ...(options.visited ?? [])].map(key));
  const links = new Map<string, {url:string;rank:number}>();
  for (const { href, rank } of candidates) {
    if (!Number.isFinite(rank) || rank <= 0) continue;
    const url = reviewLink(base, href, options.externalHosts);
    if (!url || visited.has(key(url))) continue;
    const target = new URL(url);
    if (target.protocol !== 'https:' || transactionPath(target.pathname)) continue;
    const previous = links.get(key(url));
    if (!previous || rank > previous.rank) links.set(key(url), {url,rank});
  }
  return [...links.values()].sort((a,b) => b.rank-a.rank).slice(0, options.limit).map(item=>item.url);
}

export interface DirectoryObservation {
  /** Independently assigned by the caller, never inferred from a URL alone. */
  authority: string;
  subject: string;
  value: string;
  capture: string;
  observed: number;
}

/** Require fresh, different captures from every trusted authority. Any
 * conflicting observation of the subject vetoes the decision. */
export function corroborate(subject: string, rows: readonly DirectoryObservation[],
  options: { authorities: readonly string[]; now: number; maxAge: number }) {
  const required = new Set(options.authorities);
  if (required.size < 2 || !subject.trim() || !Number.isFinite(options.now) ||
      !Number.isFinite(options.maxAge) || options.maxAge <= 0) return null;
  const captures = new Map<string,string>();
  const matched = new Set<string>();
  const value = rows[0]?.value;
  if (!value?.trim()) return null;
  for (const row of rows) {
    if (!row.authority.trim() || !required.has(row.authority) || row.subject !== subject ||
        row.value !== value || !row.capture.trim() || !Number.isFinite(row.observed) ||
        row.observed > options.now || options.now - row.observed > options.maxAge) return null;
    const owner = captures.get(row.capture);
    if (owner && owner !== row.authority) return null;
    captures.set(row.capture,row.authority);
    matched.add(row.authority);
  }
  return matched.size === required.size ? value : null;
}

/** A dated occurrence in one already isolated program, venue and season.
 * Use a stable session key where multiple offerings can share a start day.
 * Times are caller-normalized local labels. Null explicitly means unavailable.
 */
export interface DirectoryOccurrence {
  key: string;
  start: string;
  end: string;
  from: string | null;
  to: string | null;
}

function calendarDate(value: string) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}

/** Compare both directions, including multiplicity. Never return a positive
 * match for missing evidence, duplicate identities, or an incomplete read.
 * No source text, identifiers or family data in the result.
 */
export function compareOccurrences(expected: readonly DirectoryOccurrence[], observed: readonly DirectoryOccurrence[],
  options: { complete: boolean }) {
  const counts = { matched: 0, changed: 0, missing: 0, added: 0, invalid: 0, duplicates: 0 };
  function index(rows: readonly DirectoryOccurrence[]) {
    const map = new Map<string, DirectoryOccurrence>();
    for (const row of rows) {
      if (!row || typeof row.key !== 'string' || !row.key.trim() ||
          !calendarDate(row.start) || !calendarDate(row.end) || row.start > row.end ||
          [row.from, row.to].some(t => t !== null && (typeof t !== 'string' || !t.trim()))) {
        counts.invalid++;
        continue;
      }
      const id = JSON.stringify([row.key, row.start]);
      if (map.has(id)) counts.duplicates++;
      else map.set(id, row);
    }
    return map;
  }
  const stored = index(expected);
  const found = index(observed);
  for (const [id, row] of stored) {
    const other = found.get(id);
    if (!other) counts.missing++;
    else if (other.end !== row.end || other.from !== row.from || other.to !== row.to) counts.changed++;
    else counts.matched++;
  }
  counts.added = found.size - counts.changed - counts.matched;
  const complete = options.complete === true;
  return { exact: complete && counts.matched > 0 && !counts.invalid && !counts.duplicates &&
    !counts.missing && !counts.added && !counts.changed, complete, ...counts };
}

/** Join the calendar's named days to the booking feed before selecting a
 * program. A day with no offered slots still needs an explicit feed row.
 * Callers must isolate a single location and normalize local times first.
 */
export function calendarOccurrences(
  calendar: readonly { date: string; program: string; closed: boolean }[],
  availability: readonly { date: string; slots: readonly { key: string; from: string; to: string }[] }[],
): (DirectoryOccurrence & { program: string })[] | undefined {
  const open = new Map<string, string>();
  const seen = new Set<string>();
  for (const day of calendar) {
    if (!calendarDate(day.date) || seen.has(day.date) || typeof day.closed !== 'boolean' ||
        typeof day.program !== 'string' || !day.program.trim()) return;
    seen.add(day.date);
    if (!day.closed) open.set(day.date, day.program);
  }
  const result: (DirectoryOccurrence & { program: string })[] = [];
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  for (const { date, slots } of availability) {
    const program = open.get(date);
    if (!program || !Array.isArray(slots)) return;
    open.delete(date);
    const offered = new Set<string>();
    for (const slot of slots) {
      if (!slot || typeof slot.key !== 'string' || !slot.key.trim() || offered.has(slot.key) ||
          typeof slot.from !== 'string' || typeof slot.to !== 'string' ||
          !clock.test(slot.from) || !clock.test(slot.to) || slot.from >= slot.to) return;
      offered.add(slot.key);
      result.push({ program, key: slot.key, start: date, end: date, from: slot.from, to: slot.to });
    }
  }
  if (!open.size && seen.size) return result;
}

/** Return the original new rows (including caller provenance) only when every
 * stored occurrence is still present unchanged in the complete published set.
 * An empty array denotes exact agreement. Undefined requires reconciliation.
 */
export function occurrenceAdditions<T extends DirectoryOccurrence>(
  saved: readonly DirectoryOccurrence[], published: readonly T[], options: {complete: boolean},
): T[] | undefined {
  const result = compareOccurrences(saved, published, options);
  if (!result.complete || !result.matched || result.invalid || result.duplicates ||
      result.missing || result.changed) return;
  const identity = (row: DirectoryOccurrence) => JSON.stringify([row.key, row.start]);
  const known = new Set(saved.map(identity));
  return published.filter(row => !known.has(identity(row)));
}

/** A reviewed move can lead to a more specific page than the redirect
 * landing page. Match all parts exactly. No rule means no new destination.
 * The caller still owns network policy, identity checks and publication. */
export interface ReviewedMove {
  subject: string;
  from: string;
  landing: string;
  page: string;
  expires: number;
}

export function reviewedDestination(
  moves: readonly ReviewedMove[],
  input: { subject: string; from: string; landing: string; now: number },
): string | null {
  if (!input.subject.trim() || !Number.isFinite(input.now)) return null;
  const matches = moves.filter(rule => rule.subject === input.subject && rule.from === input.from &&
    rule.landing === input.landing && Number.isFinite(rule.expires) && input.now < rule.expires);
  if (matches.length !== 1) return null;
  const { from, landing, page } = matches[0];
  for (const href of [from, landing, page]) {
    const url = URL.parse(href);
    if (!url || url.href !== href || url.protocol !== 'https:' || href.length > 1500 ||
        url.port || url.username || url.password || /[?#]/.test(href) ||
        transactionPath(url.pathname)) return null;
  }
  // Both hosts must be explicitly spelled out in the rule. Limit a change
  // between landing and page to an exact host or its www alias.
  const host = (href: string) => new URL(href).hostname.replace(/^www\./, '');
  if (host(from) === host(landing) || host(page) !== host(landing)) return null;
  return page;
}

export type FactRow = readonly (string | number | boolean)[];
export interface ReviewedFacts {
  subject: string;
  page: string;
  digest: string;
  expires: number;
  rows: readonly FactRow[];
}

/** A limited field comparison against a reviewed document. The caller
 * canonicalizes the visible content, verifies the capture and selects the
 * columns. Never infer a fact from the absence of a row. */
export function matchReviewedFacts(
  rules: readonly ReviewedFacts[],
  input: Omit<ReviewedFacts, 'expires'> & { now: number; complete: boolean },
): boolean {
  const { subject, page, now, digest } = input;
  if (input.complete !== true || !subject.trim() || !Number.isFinite(now) ||
      !/^[a-f0-9]{64}$/.test(digest)) return false;
  const url = URL.parse(page);
  if (!url || url.protocol !== 'https:' || url.href !== page || url.username || url.password ||
      url.port || /[?#]/.test(page) || transactionPath(url.pathname)) return false;
  const matches = rules.filter(r => r.subject === subject && r.page === page &&
    Number.isFinite(r.expires) && now < r.expires);
  if (matches.length !== 1 || matches[0].digest !== digest) return false;
  const expected = matches[0].rows;
  if (!expected.length || input.rows.length !== expected.length) return false;
  function keys(rows: readonly FactRow[]) {
    const keys = new Set<string>();
    for (const row of rows) {
      if (!Array.isArray(row) || !row.length) return;
      for (const value of row) {
        if (typeof value === 'string' ? !value.trim() :
            typeof value !== 'boolean' && !Number.isFinite(value)) return;
      }
      keys.add(JSON.stringify(row));
    }
    if (keys.size === rows.length) return keys;
  }
  const a = keys(expected), b = keys(input.rows);
  return !!a && !!b && [...a].every(key => b.has(key));
}

/** One attempt to read a provider. `source` is a caller fingerprint of what
 * was read, such as the canonical URL plus platform. `method` names a
 * caller-defined read strategy, such as 'feed', 'html' or 'browser'. */
export interface RecoveryRead {
  source: string;
  method: string;
  at: number;
  outcome: 'complete' | 'partial' | 'failed';
}

/** Order caller-supplied read methods by recent evidence for the current
 * source. Only consecutive complete reads count. A partial or failed read
 * restarts that method's streak. Any read of a different source discards all
 * earlier evidence, even if the provider later returns to an older source.
 * Reads at the same instant count once per method, and the worst outcome wins.
 * An instant with any other source discards every read at that instant too.
 * The result is a preference only: every method stays in the order. */
export function recoveryPreference(reads: readonly RecoveryRead[], options: {
  source: string; methods: readonly string[]; now: number; maxAge: number; minSuccesses?: number;
}) {
  const { source, now, maxAge, minSuccesses = 2 } = options;
  const methods: unknown[] = Array.isArray(options.methods) ? Array.from(options.methods) : [];
  if (typeof source !== 'string' || !source.trim() || !methods.length ||
      new Set(methods).size !== methods.length || methods.some(m => typeof m !== 'string' || !m.trim()) ||
      !Number.isFinite(now) || !Number.isFinite(maxAge) || maxAge <= 0 ||
      !Number.isSafeInteger(minSuccesses) || minSuccesses < 1) throw new RangeError('Invalid recovery options');
  const list = methods as string[];
  const rank = { complete: 0, partial: 1, failed: 2 } as const;
  const usable = reads.filter(r => !!r && typeof r.source === 'string' && !!r.source.trim() &&
      typeof r.method === 'string' && Number.isFinite(r.at) && r.at <= now &&
      typeof r.outcome === 'string' && Object.hasOwn(rank, r.outcome))
    .sort((a, b) => a.at - b.at);
  // Collapse each instant so input order and duplicates cannot change the result.
  const instants: { at: number; moved: boolean; worst: Map<string, number> }[] = [];
  for (const read of usable) {
    let last = instants.at(-1);
    if (!last || last.at !== read.at) instants.push(last = { at: read.at, moved: false, worst: new Map() });
    if (read.source !== source) last.moved = true;
    last.worst.set(read.method, Math.max(last.worst.get(read.method) ?? 0, rank[read.outcome]));
  }
  let start = 0;
  instants.forEach((instant, i) => { if (instant.moved) start = i + 1; });
  const streaks = new Map(list.map(method => [method, 0]));
  for (const { at, worst } of instants.slice(start)) {
    if (now - at > maxAge) continue;
    for (const [method, outcome] of worst) {
      const streak = streaks.get(method);
      if (streak !== undefined) streaks.set(method, outcome === 0 ? streak + 1 : 0);
    }
  }
  let preferred: string | null = null;
  for (const method of list) {
    const streak = streaks.get(method)!;
    if (streak >= minSuccesses && (preferred === null || streak > streaks.get(preferred)!)) preferred = method;
  }
  const reset = start > 0;
  return {
    status: preferred ? 'preferred' as const : reset ? 'reset' as const : 'insufficient' as const,
    preferred,
    order: preferred ? [preferred, ...list.filter(m => m !== preferred)] : [...list],
    streaks: Object.fromEntries(streaks) as Record<string, number>,
    reset,
    ignored: reads.length - usable.length,
  };
}

/** A release observed for one past season, such as the date summer 2026
 * registration was published. `capture` identifies the supporting evidence. */
export interface ReleaseObservation {
  season: number;
  date: string;
  capture: string;
}

export type ReleasePrediction =
  | { status: 'predicted'; start: string; end: string; phase: 'before' | 'within' | 'after';
      seasons: number[]; ignored: number }
  | { status: 'observed' | 'insufficient' | 'conflicting'; seasons: number[]; ignored: number };

const DAY = 86400000;
/** Move a calendar date by whole years. February 29 becomes February 28. */
function shiftYears(date: string, years: number) {
  const [y, m, d] = date.split('-').map(Number);
  const year = y + years;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return Date.UTC(year, m - 1, m === 2 && d === 29 && !leap ? 28 : d);
}
// Clamp to the four-digit years a calendar date can hold. `today` is always
// inside this range, so clamping a window never changes its phase.
const FIRST_DAY = Date.parse('0000-01-01'), LAST_DAY = Date.parse('9999-12-31');
const isoDate = (time: number) =>
  new Date(Math.min(Math.max(time, FIRST_DAY), LAST_DAY)).toISOString().slice(0, 10);

/** Predict a publishing window for a future season from at least two
 * independent past seasons. Dates are caller-local YYYY-MM-DD labels. A
 * release may fall in its season's year or the year before. A capture cited
 * for more than one season is not independent and is ignored. Different dates
 * for one season, or seasons further apart than the tolerance, conflict.
 * A prediction is scheduling guidance only, never a published fact. */
export function releasePrediction(observations: readonly ReleaseObservation[], options: {
  season: number; today: string; minSeasons?: number; lookback?: number; tolerance?: number; margin?: number;
}): ReleasePrediction {
  const { season, today, minSeasons = 2, lookback = 5, tolerance = 21, margin = 7 } = options;
  const whole = (n: number, min: number) => Number.isSafeInteger(n) && n >= min;
  if (!whole(season, 1001) || season > 9999 || !calendarDate(today) || !whole(minSeasons, 2) ||
      !whole(lookback, minSeasons) || !whole(tolerance, 0) || !whole(margin, 0))
    throw new RangeError('Invalid release options');
  const valid = (o: ReleaseObservation) => !!o && Number.isSafeInteger(o.season) &&
    typeof o.capture === 'string' && !!o.capture.trim() && calendarDate(o.date) && o.date <= today &&
    [o.season - 1, o.season].includes(Number(o.date.slice(0, 4)));
  const owners = new Map<string, Set<number>>();
  for (const o of observations) if (valid(o)) owners.set(o.capture, (owners.get(o.capture) ?? new Set()).add(o.season));
  const independent = observations.filter(o => valid(o) && owners.get(o.capture)!.size === 1);
  const ignored = observations.length - independent.length;
  const current = independent.filter(o => o.season === season);
  if (current.length) return { status: 'observed', seasons: [season], ignored };
  const dates = new Map<number, Set<string>>();
  for (const o of independent) {
    if (o.season < season && o.season >= season - lookback)
      dates.set(o.season, (dates.get(o.season) ?? new Set()).add(o.date));
  }
  const seasons = [...dates.keys()].sort((a, b) => b - a);
  if ([...dates.values()].some(set => set.size > 1)) return { status: 'conflicting', seasons, ignored };
  if (seasons.length < minSeasons) return { status: 'insufficient', seasons, ignored };
  const projected = seasons.map(s => shiftYears([...dates.get(s)!][0], season - s));
  const first = Math.min(...projected), last = Math.max(...projected);
  if ((last - first) / DAY > tolerance) return { status: 'conflicting', seasons, ignored };
  const start = isoDate(first - margin * DAY), end = isoDate(last + margin * DAY);
  const phase = today < start ? 'before' : today <= end ? 'within' : 'after';
  return { status: 'predicted', start, end, phase, seasons, ignored };
}

/** When one field was last completely confirmed (epoch milliseconds or
 * null if never) and how long that confirmation stays current. */
export interface FieldEvidence {
  field: string;
  checked: number | null;
  maxAge: number;
}

/** Select the fields whose evidence has expired, oldest first. Unknown or
 * future check times are always due. A due field touched by a pending review,
 * or any review touching an identity field, is held instead (see
 * `canObserveFields`). `next` is the earliest expiry among fresh fields. */
export function fieldRechecks(fields: readonly FieldEvidence[], options: {
  now: number; limit?: number; reviews?: readonly (readonly string[])[]; identity?: readonly string[];
}) {
  const { now, limit = Infinity, reviews = [], identity = [] } = options;
  if (!Number.isFinite(now) || !(limit === Infinity || (Number.isSafeInteger(limit) && limit >= 0)))
    throw new RangeError('Invalid recheck options');
  const seen = new Set<string>();
  const due: { field: string; at: number }[] = [];
  const fresh: string[] = [], held: string[] = [], unknown: string[] = [];
  let next: number | null = null;
  for (const evidence of Array.isArray(fields) ? Array.from(fields) : [null]) {
    if (!evidence) throw new RangeError('Invalid field evidence');
    const { field, checked, maxAge } = evidence;
    if (typeof field !== 'string' || !field.trim() || seen.has(field) || !Number.isFinite(maxAge) || maxAge <= 0)
      throw new RangeError('Invalid field evidence');
    seen.add(field);
    const known = typeof checked === 'number' && Number.isFinite(checked) && checked <= now;
    if (!known) unknown.push(field);
    const at = known ? checked + maxAge : -Infinity;
    if (at > now) {
      fresh.push(field);
      next = next === null ? at : Math.min(next, at);
    } else if (!canObserveFields([field], reviews, identity)) held.push(field);
    else due.push({ field, at });
  }
  due.sort((a, b) => Number(a.at > b.at) - Number(a.at < b.at));
  const order = due.map(d => d.field);
  return { recheck: order.slice(0, limit), deferred: order.slice(limit), held, fresh, unknown, next };
}

/** A caller-canonicalized value. Null explicitly means none. */
export type FactValue = string | number | boolean | null;

/** One field of a pending proposal. Omit `current` when the current value is
 * unknown. `decided` is the latest editorial decision on the field, if any. */
export interface ProposedField {
  field: string;
  proposed: FactValue;
  current?: FactValue;
  decided?: number | null;
}

/** Decide whether a pending proposal is demonstrably obsolete. Every field
 * must either already hold the proposed value in a complete reading taken
 * after the proposal, or have an editorial decision made after it. A proposal
 * under review, younger than `minAge`, or with malformed data is never
 * eligible. Retirement closes the proposal only. It applies nothing. */
export function proposalRetirement(
  proposal: { created: number; reviewing: boolean; fields: readonly ProposedField[] },
  options: { now: number; minAge: number; observed: number | null; complete: boolean },
) {
  const { now, minAge, observed, complete } = options;
  if (!Number.isFinite(now) || !Number.isFinite(minAge) || minAge < 0)
    throw new RangeError('Invalid retirement options');
  const created = proposal?.created, raw = proposal?.fields;
  // Copying fills holes in sparse arrays with undefined so they are checked.
  const fields: (ProposedField | undefined)[] = Array.isArray(raw) ? Array.from(raw) : [];
  const value = (v: unknown) => v === null || typeof v === 'boolean' || typeof v === 'string' ||
    (typeof v === 'number' && Number.isFinite(v));
  const invalid = typeof created !== 'number' || !Number.isFinite(created) || created > now || !fields.length ||
    new Set(fields.map(f => f?.field)).size !== fields.length ||
    fields.some(f => !f || typeof f.field !== 'string' || !f.field.trim() ||
      !value(f.proposed) || (f.current !== undefined && !value(f.current)) ||
      (f.decided != null && (!Number.isFinite(f.decided) || f.decided > now)));
  const result = { eligible: false, blockers: [] as ('invalid' | 'reviewing' | 'recent')[],
    applied: [] as string[], superseded: [] as string[], unknown: [] as string[], open: [] as string[] };
  if (invalid) return { ...result, blockers: ['invalid' as const] };
  if (proposal.reviewing !== false) result.blockers.push('reviewing');
  if (now - created < minAge) result.blockers.push('recent');
  const read = complete === true && typeof observed === 'number' && Number.isFinite(observed) &&
    observed > created && observed <= now;
  for (const f of fields as ProposedField[]) {
    if (read && f.current !== undefined && f.current === f.proposed) result.applied.push(f.field);
    else if (f.decided != null && f.decided > created) result.superseded.push(f.field);
    else if (!read || f.current === undefined) result.unknown.push(f.field);
    else result.open.push(f.field);
  }
  result.eligible = !result.blockers.length && !result.unknown.length && !result.open.length;
  return result;
}

export { planSourceCheck, type SourceCheckInput } from './source-check.js';

export * from "./source-operations.js";
export * from "./admin-operations.js";
export * from "./helper.js";
export * from "./names.js";
export * from "./requests.js";
export * from "./secrets.js";
export * from "./agent-keys.js";
export * from "./model-prices.js";
export * from "./reconciliation.js";

export * from "./provider-cooldown.js";

export * from "./source-permissions.js";
