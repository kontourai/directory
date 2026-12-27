# Compare two snapshots

Use `compareSnapshots` when the saved records and the new read use the same schema. A historical baseline is fine. The new read needs its own time and scope. If the two sources have different shapes, [use the existing monitor](../README.md#comparing-records-across-two-systems-0220) with separate projections.

## Check one change

The following fictional source reports that a listing lost its confirmation. Keep the original arrays available privately so a reviewer can find the affected records.

```js
import { compareSnapshots } from '@kontourai/directory'

const report = compareSnapshots({
  expected: { scope: ['studio', 'north'], extent: 'full', count: 1,
    rows: [{ slug: 'clay', confirmed: true }] },
  capture: { scope: ['studio', 'north'], extent: 'full', count: 1, observedAt: 1000,
    rows: [{ slug: 'clay', confirmed: false }] },
  now: 1200, maxAge: 500, fields: ['confirmed'],
  project: row => ({ key: row.slug, values: { confirmed: row.confirmed } }),
})
// report.exceptions[0].changed is ['confirmed']
```

Run `npm run build && node examples/snapshots.mjs` in the repository. The [executable examples](../examples/snapshots.mjs) cover both a directory export and a schedule. CI installs the packed release in an empty project and runs the examples there.

## Supply the boundaries

- Use an ordered list of identifiers, such as publisher, jurisdiction, season and query revision. Every part must be a nonblank string without surrounding whitespace or a safe integer. Numeric and text identifiers are distinct. Include all parts on both sides. Derive the captured scope from the saved read. Copying today's settings onto it defeats the check.
- If you know when the baseline was observed, pass `expected.observedAt` in epoch milliseconds. A capture older than that observation is blocked as `invalid`, even if someone verified it later. Equal timestamps are allowed. The baseline may be historical. Omit this property for an undated baseline. Use actual observation times, independent of any dates in the records.
- Pass `null` for a missing capture. Only declare `full` after checking pagination, truncation and the intended population. Both sets must be full. Pass the advertised count when available, including zero. Omit the property when the source has no count. A matching count cannot establish that a publisher returned every record.
- Use epoch milliseconds for `now` and `observedAt` and a positive duration in milliseconds for `maxAge`. A read exactly that old is stale. An optional `verifiedAt` must describe an explicit verification between observation and now. It cannot extend freshness.
- A failed check yields `blocked` with no exceptions. Inspect `reason`. A missing capture, changed or invalid scope, stale read, invalid timestamp or limited set needs attention before comparing. A count mismatch or a hole in an array is treated as limited.

## When identity needs context

Supply either `project(row)` or `prepare(expectedRows, observedRows)`. The latter runs once per usable comparison and returns a projector. For example, two workshops can share a label. A host that uses their times to break ties needs to see duplicate labels on either side. Build that index here. Both callbacks should be pure and leave the arrays in their original order.

The host owns identity and field meaning. Parse malformed input before use. Supply a null key for unknown identity, use fixed public field names and keep unknown values null. An unknown fee differs from an explicitly recorded zero. Duplicate keys remain ambiguous. A shifted date used in a key can produce two one-sided exceptions. Review both before making a decision.

## Act on the report

`empty` gives no assurance. `same` means every selected value agreed on at least one pair and there were no exceptions. `review` contains positions and field names. Keep those positions tied to the original arrays. The report omits keys, scope and values. It proves neither authenticity nor a right to publish. Leave fetching, consent, storage, corrections, notifications and authorization with the application.

## Review several sources together

Call `summarizeSnapshots([firstReport, secondReport, null])` with one result per planned comparison. Build that list from the sources you intended to check. Put `null` where a check never ran. A list built only from successful reads hides missing sources.

An empty plan, a missing run, a blocked check or an empty comparison makes the summary `incomplete`. Otherwise it returns `review` if any source needs attention and `same` if all agreed. The `sources` counts separate blocked (including missing), empty, review and same results. The `matched` and `exceptions` totals still include usable comparisons when coverage is incomplete. One ambiguous group counts as one exception. No positions or field names enter the summary. Keep the individual reports locally for investigation.

## Resolve a repeated identity

Directory 0.26.0 or later supports repeated identities. Call `prepareIdentity(before, after, primary, distinguish)` inside `prepare` after scope and freshness validation. Both functions return ordered parts, each a nonblank trimmed string or safe integer. Keep identifiers, normalized dates and names in the host. Return null for missing facts. Use the returned function on the original rows. Keys are local to this comparison.

For example, a workshop label and date may identify a single session even when its time changes. When either side has two sessions on that day, supply both start and end as secondary evidence. For listings sharing a venue and title, supply the performance date and time. If any member lacks secondary evidence, the entire group stays ambiguous. Identical secondary values still collide. Missing primary evidence stays unidentified. These results guide review and grant no write authority.
