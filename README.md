# @kontourai/directory

A TypeScript library for independent, curated local directories. Install the [release archive](https://github.com/kontourai/directory/releases/download/v0.2.0/kontourai-directory-0.2.0.tgz) with npm or pnpm. No runtime dependencies are required.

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
