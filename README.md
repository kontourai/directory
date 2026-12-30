# @kontourai/directory

A TypeScript library for independent, curated local directories. Install the [release archive](https://github.com/kontourai/directory/releases/download/v0.27.0/kontourai-directory-0.27.0.tgz) with npm or pnpm. No runtime dependencies are required. The `mcp` entry point needs `@modelcontextprotocol/server`, and `sign-in` needs `openid-client`.

```js
import { defineDirectory, sharedSlots } from '@kontourai/directory'

const site = defineDirectory({
  brand: 'Open Studio', region: 'Colorado', origin: 'https://studio.example',
  item: 'workshop', items: 'workshops',
  areas: [{ slug: 'north', name: 'North', cities: ['Loveland'] }]
})
site.countLabel(2) // 2 workshops
sharedSlots(['Sat', 'Sun'], [['Sat', 'Sun'], ['Sun']]) // ['Sun']
```

Run `npm ci && npm test` to build and test with Node 22 or later.

## Contracts

- `sharedSlots` returns the intersection of selected times in display order. Empty selections never imply availability.

- `defineDirectory` takes one brand, HTTPS origin, item labels and geographic areas per site. `includes` checks source cities against a curated list. An unknown city needs review. Matching does not infer commuting distance.
- `areaCards` searches published areas and actual venue cities. It puts matching cities first and suppresses empty areas. Only pass public summaries.
- `selectedScope` narrows server-authorized areas. An empty list grants no rows. Only an authenticated global administrator should receive an undefined scope. Resolve ownership again on every mutation.
- `parseSelection` accepts only the configured choices. Each host defines how choices match items. Keep free text, user identity and tracking parameters out of the choices.
- `matchChanges` compares matching, public records by stable identity. Save the initial IDs when following. Acknowledge only IDs the viewer actually received. Keep earlier acknowledgments so a temporary removal or rename cannot generate a second notification.
- `canonical` and `itemList` build public metadata from local routes. Filter and order public rows before calling. Escape less-than characters when embedding JSON in HTML.

## Operating boundaries

Use a separate database, authentication project, storage, email sender and analytics property per independent site. The library runs in memory. It provides no tenant isolation. A geographic filter cannot be used to isolate customers.

Keep each site's evidence requirements, review roles, item schema, matching policy, pricing and regulatory decisions in the host. A date check never implies seat availability. A workshop may need a prerequisite and tool list where a summer camp needs grade eligibility and pickup times.

### Planning and quality

Use `coverage(required, offered)` to compare time windows in a single time zone.
Pass null for unknown hours. Adjacent periods can cover the whole requested interval.
Use `leastCostCover(required, choices, slots, cost)` for up to 12 distinct slots,
such as weekdays of a workshop. Filter choices for eligibility, hours, conflicts
outside those slots and availability first. Each required slot can occur once.
Use integer minor currency units or null for an unknown price. An impossible
request returns null. The result contains the cost and original items.
Use `readiness(rows, {current: row => row.checkedAt >= cutoff, priced: row => row.price != null})`
to measure complete rows and missing fields against a common population.
The host chooses its freshness cutoff. An empty population has no percentage.

### Evidence and refreshes

Use `evidenceCoverage(rows, checked, flags)` on the exact set of records a visitor can see.
Only pass `disputed` for a conflict affecting published facts. Missing rows return
`pending` even when the parent has been verified. A successful crawl alone does
not establish verification.

Use `refreshWindow` with epoch milliseconds and a host-defined interval in
milliseconds. Supply the most recent attempt, including failures. A hold gives
a null next time. An opening after that attempt may shorten the interval while
respecting the cooldown. The result describes eligibility. Batch capacity and
job scheduling determine the actual run.

Use `reviewLink(base, href, externalHosts)` to select candidate links from
a trusted source and explicitly approved external hosts. This does not authorize
network access. Apply the host's egress and robots rules before fetching.

### Search across areas

Use `selectedValues(offered, input)` to validate a non-empty multi-select filter.
It returns choices in the offered order or null if any choice is invalid. Omit
a facet for an unrestricted search. Pass validated area slugs and cities to
`venueMatcher(site.areas, { areas, cities })` and filter the public collection
once using each venue city. A record that matches two regions appears once.
Keep moderator grants separate using `selectedScope`.

### Planning and preference matches

Use `planOverview(slots, selections, rules)` for one participant. Define how
each selected record covers a slot, whether two records overlap and what
each costs in integer minor units. The last selection per ID wins. The result
reports uncovered slots, conflicting IDs, a known subtotal and an unpriced
count. Decide whether a partial slot counts as covered in the host.

`explainFit(criteria)` separates matched, mismatched and missing preferences.
Use null for missing evidence and undefined for preferences the user skipped.
An empty set of criteria never produces a positive match.

### Scheduled observations

Use `canObserveFields` with canonical field names, pending reviews and identity
fields before reading a single facet. Repeat the check under the write lock.
`announcedRefresh` honors a one-time provider date and returns to the normal
interval after the next attempt. `discoveryLinks` ranks public HTTPS links and
excludes transaction paths and previously visited URLs, including trailing slash aliases. Validate paths, redirects, robots and egress
in the caller. `corroborate` accepts an exact value only when all required
authorities supply fresh, distinct captures for the same subject. Assign each
authority from a trusted registry. Multiple URLs can share an authority.
The host owns approval policy, evidence persistence and rollback.

For transient read errors, pass `retry: { failures: 1, delays: [900000, 86400000] }`
to `refreshWindow` or `announcedRefresh`. Count consecutive failures of the
same source. Reset on success or a source change. The first failure can retry
after 15 minutes, the second after a day. Later failures use the regular
interval. A retry never delays a normal check, bypasses a hold or cooldown,
or preempts a scheduled release. Handle permanent failures separately.

### Comparing snapshots of one schema (0.24.0)

Use [compareSnapshots](docs/snapshots.md) for two sets of the same kind of
record. It checks independently supplied scope, source age, completeness
and declared counts before the host prepares an index or reads row values.
Supply a dated baseline to reject older reads. Use `summarizeSnapshots` to
count findings across a planned set of comparisons while keeping missing or
empty sources visible. The guide includes runnable examples.

### Comparing records across two systems (0.22.0)

Run `npm run build && node examples/monitors.mjs` in this checkout to try
one review loop with a venue calendar, a camp schedule, a public register
and a municipal permit feed. The examples use invented data.

Use `defineMonitor` when the local records and the source have different
shapes but share an exact identity. Choose one authorized population, a
stable key and the fields the source can actually establish. For example,
compare jobs that should have completed inspection with the city's records
for those permit numbers in the same jurisdiction.

```js
import { defineMonitor } from '@kontourai/directory'

const check = defineMonitor({
  fields: ['status'], maxAge: 86400000,
  expected: job => ({ key: job.permit, values: { status: 'Complete' } }),
  observed: p => ({ key: p.permitnum, values: { status: p.statuscurrent } }),
})
const now = Date.now()
const binding = 'example-city:electrical:2026'
const capture = { binding, observedAt: now - 60000, extent: 'full' }
const jobs = [{ permit: 'P-1' }]
const permits = [{ permitnum: 'P-1', statuscurrent: 'Expired-Closed' }]
const report = check({ expected: jobs, observed: permits, binding, capture, now })
// report.state === 'review' and report.exceptions[0].changed contains 'status'
```

The host runs the check. It performs no fetching or scheduling. For already
normalized lists use `reconcileRecords(expected, observed, { fields, evidence })`
with the result of `sourceEvidence`. In either case times are epoch milliseconds
and `maxAge` is a duration in milliseconds.

Bind the capture to the source configuration, filters and scope. Use the
actual capture time and mark truncated or failed reads as limited or missing.
If the local baseline is incomplete, stop before comparing. A final date
alone can also mean an expired permit.

- `blocked` returns one source problem for staff. Stale, partial, missing,
  invalid or differently bound evidence produces no row comparisons.
- `empty` means both lists were empty. `same` requires at least one pair
  and agreement on every selected field. Neither grants verification.
- `review` includes exceptions for `changed` or `uncertain` pairs, duplicate
  keys (`ambiguous`), unusable keys (`unidentified`) and keys seen on only
  one side (`expectedOnly`, `observedOnly`). A one-sided key is a prompt to
  investigate. Never remove a record automatically. Unknown values preserve
  any known differences alongside the missing field names.

Pass exceptions to `workQueue` with the site's urgency and review policy.
Their `expected` and `observed` positions index only the original arrays.
Resolve them locally before reordering. Keep durable IDs and source revisions
in the host and recheck them under lock before a decision. Use fixed field
names and send only authorized aggregate counts to notifications. Keep
identity review, publication, consent and availability decisions separate.

### Comparing schedules

Use `compareOccurrences(saved, published, { complete })` after isolating one
program, location and season. Set `complete` only when the entire schedule was
read. The same key may repeat on different days. Include the time slot or
track in the key for distinct sessions starting on the same date. Dates use
YYYY-MM-DD. Normalize local time labels before comparing and use null for
unavailable times. Two nulls agree but do not establish hours.

The result separates missing and added options from changes to end dates
or hours. A duplicate key on the same start date, an invalid row, an empty
schedule or a partial read prevents an exact match. The host decides how to
handle changes and whether to record limited freshness.

When a provider separates a named calendar from booking availability, call
`calendarOccurrences(calendar, availability)` for one site before filtering by
program. Supply explicit closed days and one row per open date with unique
slot keys and same-day local HH:mm times. An empty slots array explicitly
offers no slots. A missing day, extra day, duplicate, closed-day offering or
invalid time returns undefined. Preserve that failure when comparing a subset.

Use `occurrenceAdditions(saved, published, { complete })` to prepare an
additive review. The result preserves the original new rows and their
citations in provider order. An empty array means exact agreement. An empty
baseline, incomplete read, duplicates, invalid rows, removals or changes
return undefined. Validate the program scope, rates and evidence separately
before adopting any additions.

Use `reviewedDestination(moves, { subject, from, landing, now })` to look up
an independently checked program page after observing a site move. Supply
canonical HTTPS URLs and epoch milliseconds. The subject, original page and
observed landing must match exactly one unexpired rule. Each rule names its
own destination. A match only identifies a candidate for monitoring. Apply
robots, network, route and content checks separately. Keep publication and
any replacement of the original listing under editorial control.

Use `matchReviewedFacts` when an operator has checked a set of facts on a
specific page. Supply a stable subject key, the exact HTTPS page, a SHA-256
digest of the reviewed document and an expiration in epoch milliseconds.
Compare fresh, complete captures using the same canonicalization. Project
the saved values into typed tuples in the same column order. Row order is
irrelevant. Duplicates, missing rows, ambiguous rules and changed documents
require another review. A match covers only the selected fields. Network
permissions, capture integrity, publication and verification remain with
the caller.

### Evidence freshness and recovery

These helpers return scheduling and review guidance. None of them reads a
provider, publishes a value, verifies a listing or records an attestation.
All times are epoch milliseconds unless noted. The host persists the inputs.

Use `recoveryPreference(reads, { source, methods, now, maxAge, minSuccesses })`
to choose which caller-defined read method to try first for one provider.
Record every attempt as `{ source, method, at, outcome }` with outcome
`complete`, `partial` or `failed`. `source` is a fingerprint of what was read,
such as the canonical URL and platform. Only consecutive complete reads within
`maxAge` (inclusive) count, and at least `minSuccesses` (default 2) are needed.
A partial or failed read restarts that method's streak. Reads at the same
instant count once per method, and a failure or partial read wins. A read of
any other source discards all earlier evidence and every read at that instant,
whatever the input order. Returning to an old source starts over and the
status is `reset`.
The longest streak wins and ties keep the caller's order. `order` always
contains every configured method, so fallbacks still run. Unknown methods are
skipped. Malformed and future reads are counted in `ignored` and never help.

```js
recoveryPreference(reads, { source: 'https://camp.example/summer|html', methods: ['feed', 'html', 'browser'],
  now: Date.now(), maxAge: 90 * 86400000 })
// { status: 'preferred', preferred: 'browser', order: ['browser', 'feed', 'html'], streaks, reset: false, ignored: 0 }
```

Use `releasePrediction(observations, { season, today })` to estimate when a
provider will publish a future season. Each observation is `{ season, date,
capture }`, where `date` is the local YYYY-MM-DD date the release was
published or first seen, in the season's year or the year before. At least
`minSeasons` (default 2) distinct past seasons within `lookback` (default 5)
seasons are required. A capture cited for more than one season is not
independent and is ignored, as are invalid dates and dates after `today`.
Repeated captures of the same date corroborate. Different dates for one
season, or projected dates more than `tolerance` days apart (default 21), are
`conflicting`. Dates project to the target year by month and day; February 29
becomes February 28. The window widens by `margin` days (default 7) on each
side, both ends inclusive, and is clamped to `0000-01-01` through
`9999-12-31`. `phase` is `before`, `within` or `after` relative to
`today`. `after` means only that the window lapsed. It never means the season
was or was not published. Any valid observation for the target season returns
`observed` with no window. Store predictions apart from facts and confirm a
release through the normal review path. To schedule an earlier check, convert
`start` to the host's local midnight and pass it as the `opening` of
`refreshWindow`. Holds and cooldowns still apply.

```js
releasePrediction([
  { season: 2025, date: '2025-02-03', capture: 'snap-1' },
  { season: 2026, date: '2026-02-10', capture: 'snap-2' },
], { season: 2027, today: '2026-12-16' })
// { status: 'predicted', start: '2027-01-27', end: '2027-02-17', phase: 'before', seasons: [2026, 2025], ignored: 0 }
```

Use `fieldRechecks(fields, { now, limit, reviews, identity })` to select the
facts of one record whose evidence has expired. Each field is `{ field,
checked, maxAge }`, where `checked` is the last complete confirmation of that
field or null. A field is due when `now >= checked + maxAge`. Null, invalid and
future times are `unknown` and always due first; then the oldest expiry wins.
Due fields beyond `limit` are `deferred`. A due field that a pending review
touches, or every due field when any review touches an identity field or is
empty, is `held` (the same rule as `canObserveFields`). `next` is the earliest
expiry among fresh fields, or null. Duplicate fields and invalid `maxAge`
throw. After a partial read, advance `checked` only for fields that were
completely confirmed. Check reviews again under the write lock.

Use `proposalRetirement(proposal, { now, minAge, observed, complete })` to
decide whether a pending proposal can be closed automatically. The proposal is
`{ created, reviewing, fields }` with fields `{ field, proposed, current?,
decided? }`. Values are canonical strings, finite numbers, booleans or null;
omit `current` when unknown. A field is `applied` when a complete reading
taken after the proposal (`created < observed <= now`) already holds the
proposed value, and `superseded` when an editorial decision on that field
came after the proposal. Otherwise it is `unknown` or `open`. Only a proposal
whose every field is applied or superseded is eligible. Pass `reviewing: true`
whenever a reviewer has claimed, opened, commented on or otherwise started it;
anything other than `false` blocks retirement. Proposals younger than `minAge`
are `recent`. Malformed data, including sparse or missing fields, returns only
the `invalid` blocker. A provider
page that no longer shows the proposed value is not proof of obsolescence;
leave that to review. Retire by closing the proposal reversibly, never by
applying, deleting or attesting anything, and recheck under the write lock.

### Source check planning

Use `planSourceCheck` for a provider page or a structured feed. Supply epoch
milliseconds for one source and configuration. Pass the latest attempt and
the last complete observation separately. A successful unchanged read counts
as complete. A partial extraction, failed import or queued job cannot advance
that clock. This records freshness only. Verification is a separate decision.

```js
const plan = planSourceCheck({
  now: Date.now(), allowed: true, attempt: null, completed: null, requested: null,
  interval: 86400000, cooldown: 1800000, requestLifetime: 7200000, runTimeout: 5400000
})
```

Use `opening` for a scheduled event such as registration. The first unconsumed
trigger wins, subject to cooldown. An opening does not create a manual request.
Supply `requestLifetime` when a request exists and `runTimeout` for an active run.
Hosts without those states can omit these durations.

Only an explicit allow permits work. A fresh request after the latest attempt
advances the next read subject to cooldown. An attempt consumes earlier
requests. Use `canRequest` to offer a manual check and `due` to choose
eligible jobs. A running job blocks both until its timeout. A stall permits
recovery under the same cooldown and schedule. Optional transient failure
delays follow `refreshWindow`. Never use this in place of an execution lock.
Authorize the source and caller independently, recheck under a lock, and
keep fetch, validation, storage and publication policy in the host.

### Source operations

Use [source permissions](docs/source-permissions.md) to check each intended use against the host's current decisions and open requests. A calendar pause can stop collection while previously published events stay available. A listing suppression also blocks bulk reuse.

`sourceRegistry` snapshots server-owned policies. Use `permits(id, use)` before scheduling. Unknown or disabled sources and unlisted uses are denied. Policies specify normal interval, cooldown and maximum observation age in milliseconds. Keep URL validation, site rules and authorization at the point of use.

`sourceEvidence(binding, observation, now, maxAge)` compares an opaque source revision with the saved observation. Change the binding when a URL, release or relevant configuration changes. Supply `verifiedAt` only for an explicit verification of that exact full observation. A partial read or a new URL cannot inherit it. Pass the result to `sourceHealth` alongside host holds, reviews and attempt state. Its action is advice for the operator, never permission to fetch or publish.

`sourceBatch` selects eligible unique items in the caller's priority order. A budget uses whole units, such as microdollars or calls. Unknown, negative and unaffordable costs are skipped. An estimated budget limits planned work only. Enforce actual spend at the provider boundary. `sourceWorkers(n).run(task)` bounds concurrent work within one worker process and releases capacity on failure. Use the same instance for the whole run. Keep distributed locks, retry timing and persistent spend accounting in the host.

`sourceDecision(current, submitted, context)` returns a minimal audit event or null. Read the current revision under lock, scoped to the authenticated actor. Include the previous decision in the revision to prevent replay. Pass the actor, clock and allowed outcomes from the server. Persist the decision and its effects in the same transaction. The library stores no data.

### Admin operations

Pass only authorized work to `workQueue`. Supply state, urgency, start time in
milliseconds and optional counts of failures, overdue work and changes. The
digest counts can overlap. Use the corresponding local targets for direct
actions. Never serialize the targets or full rows into notifications.

`sourceDelta` compares explicit field names on two observations of the same
subject. Keep original evidence and revision IDs in the host. Missing, blank
and null values mean unknown. `automationPolicy` gates observation on host
permission and holds. Reusing evidence also requires a complete, unchanged
comparison. The host still enforces freshness, trust, cost, consent and locks.
Neither operation grants permission to publish, approve or change access.

`outcomeRate` computes events per 100 opportunities, returning null for an
empty denominator. Label independent event counts separately from conversions.

### Editorial drafts

[Compare alternatives](docs/drafts.md) before preparing a change. The optional
`@kontourai/directory/drafts` entry point keeps version history and feedback
for one brief in memory. The [example](examples/drafts.mjs) tries both a
description and a structured set of cards. Editors can also [choose examples for
one request](docs/drafts.md#choose-examples-for-one-request) and summarize
outcomes without including the text. Use a build containing these additions.

### Staff helper

Start with the [shared site action pattern](docs/site-actions.md) and its
[runnable example](examples/site-actions.mjs) when adding a website action
that a chat or agent should also be able to use.

`createHelper({ tools })` serves one list of tools to a chat, an outside agent and
a script. Each tool names its inputs and either looks or changes. The host supplies
the tools, access, storage and routes.

```js
const helper = createHelper({ tools: [
  { kind: 'look', name: 'stock', label: 'What is left', about: 'How many of each thing are left.',
    run: async shop => ({ summary: `${await shop.count()} left.` }) },
  { kind: 'change', name: 'close', label: 'Close the shop', about: 'Close it for today.', allowed: shop => shop.owner,
    plan: async () => ({ summary: 'Close the shop today?', label: 'Close it' }),
    apply: async shop => { await shop.close(); return { summary: 'The shop is closed.' } } },
] })
```

- `call` checks access and input, then looks or plans. It never changes anything.
- `confirm` takes the `revision` of a plan. It plans again and applies only when the
  result is the same. Call it only from something a signed-in person pressed, on a
  route protected against cross-site requests. Return what the plan depends on as
  `basis`. Two confirmations at the same moment are the host's to lock.
- `ask` lets a model choose tools and word the answer. It makes at most three calls
  in one deadline. The model sees text without addresses, emails or ids. A failed
  call, or an answer that claims a change, falls back to the tools' own words. Pass
  `{ off: 'why' }` to run without a model.
- `list` gives JSON Schema inputs, ready for an MCP server. `helperText` gives an
  outcome as plain text, with a link where a person can confirm.

`withSpendingLimit(runtime, { ledger, price, model })` wraps any runtime with an
`invoke` method. It sets aside the most a call could cost, then records what it came
to. `reserve` must check the total and write the entry in one locked step. Turn off
retries inside the runtime, because they are billed but not counted.

`agentEndpoint` from `@kontourai/directory/mcp` serves the same tools to an outside
assistant over MCP. It returns a function from `Request` to `Response`. The host
looks up the key, limits its use and says where a person confirms a change. An
assistant can never confirm one.

### Names, requests, codes and prices

- `nameKey` gives a comparison key for a name. `similarity` scores two prepared
  texts from 0 to 1. `closestName` finds the known name worth asking about, or null.
  None of them decides that two things are the same.
- `fromOwnPage` checks that a browser sent the request from the site's own page.
  `readJson` and `readLimited` stop reading at a byte limit. Check who is signed in
  separately.
- `agentKeys` makes and checks the keys people give their own assistants. The host
  stores a hash, a name and whose it is, and passes `open` to `agentEndpoint`.
  `connectCommand` is what to paste into Claude Code.
- `newSecret` makes a code for a link or key, `secretHash` is what to store, and
  `looksSecret` turns away anything else before a lookup. Passwords need a slow hash.
- `modelPrice` returns list prices last checked on `pricesChecked`, or null for a
  model that is not listed. `dearest` keeps a spending limit safe for those.

### Signing in through a company

`@kontourai/directory/sign-in` lets people come in through Google, Facebook, Discord or
X at the host's own address, so that is the address the company shows them. The host
keeps the accounts and sets the cookies.

```ts
import { finish, providers, start } from '@kontourai/directory/sign-in';

providers();                                       // the ones with GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET set, and so on
const { to, started } = (await start('google', 'https://example.com/account/google/back'))!;
// Keep `started` in an HttpOnly cookie for ten minutes and send the browser to `to`.
const came = await finish(new URL(address), started);   // null when anything does not add up
```

- `start` asks for an address only. `{ name: true }` as its fourth argument asks Google
  for what they are called too.
- `came.who.sure` means the company runs that mailbox. Otherwise send the address a
  link before trusting it, or anyone could claim it.
- `came.proof` holds what Google signed, for a host whose accounts are kept by a
  service that checks it too. With Supabase:
  `signInWithIdToken({ provider: 'google', token: proof.idToken, access_token: proof.accessToken, nonce: proof.nonce })`.
- `SIGN_IN_STAND_IN=http://127.0.0.1:<port>` offers a pretend company for browser
  tests. Any other address is ignored.

## License

Directory is available under the [Apache License 2.0](LICENSE). The license is included in the npm package starting with version 0.24.1. Third-party peer dependencies retain their own licenses.

## Pause a busy provider

Create one `providerCooldown({ delayMs: 60_000 })` per independent quota and share it across workers in that process. Call `gate.run(() => runtime.invoke(request))` outside any spending or usage wrapper. The first structured `RATE_LIMITED` error reaches the caller unchanged. A host with a different error contract can supply a `limited(error)` predicate. Never classify failures from page content.

During the pause, new calls reject with `ProviderCooldownError` and an epoch millisecond `retryAt`. Mark these checks incomplete and leave freshness unchanged. When the delay expires, one call can test recovery. Other callers still defer while it runs. A successful test reopens the gate unless another rate limit intervened. An unrelated test error allows another single probe. Calls already running finish normally. The gate has no timer, persistent state, retry loop, cross-process coordination or control over provider SDK retries. Keep request deadlines and any later scheduling in the host.

### Browser session checks

The [session conformance tests](session-conformance.test.mjs) run one contract against a persistent SQLite registry and a revocation model that reopens the same in-memory store. Hosts can adapt the test factory and inject an integer clock in seconds. Only digests and fictional subjects enter the test stores. Each sign-in needs a fresh random identity, even within the same second.

The registry requires a positive match on every request. A lost registry signs everyone out. The revocation model assumes the host authenticates the claims first and stores account generations durably. Losing revocations could revive old sessions. Reject requests during an outage, keep generations through cleanup and invalidate existing sessions before replacing a lost store. Exercise real concurrent writers and restart behavior in each host. The in-process tests check competing calls, expiry and reopening. No storage, cookie or provider API is added to the package.
