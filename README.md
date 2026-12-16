# @kontourai/directory

A TypeScript library for independent, curated local directories. Install the [release archive](https://github.com/kontourai/directory/releases/download/v0.13.0/kontourai-directory-0.13.0.tgz) with npm or pnpm. No runtime dependencies are required.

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

Keep each site's evidence requirements, review roles, item schema, matching policy, pricing and regulatory decisions in the host. A date check never implies seat availability. A workshop may need a prerequisite and tool list where CampFit needs grade eligibility and pickup times.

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
