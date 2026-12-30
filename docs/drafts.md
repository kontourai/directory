# Compare drafts before review

Use `createDraftHistory` from `@kontourai/directory/drafts` for one editing session on one record. The [runnable example](../examples/drafts.mjs) handles a listing and a set of cards. This separate entry point needs no framework, model, storage or server. It first appears in builds containing this change.

## A guided rewrite

1. The host authenticates the editor, loads a scoped record and shows the brief, source and unknowns. Start with one or more alternatives of the form `{ value, origin }`. Supply plain, cloneable data with a trusted origin label. Keep access tokens, shared memory and private context out of the values.
2. Use the zero-based index in `history.versions` for the life of this session. Call `feedback(index, 'pass' | 'revise', reason)` to leave a note. All options can be passed over. A note records intent. The host decides whether the option may be reconsidered.
3. Call `revise(parent, { value, origin }, reason)` for an edit or validated suggestion. The returned index identifies a new branch. The old version stays intact. Supply only explicitly chosen examples to a writer. A shortlist gives no permission to train a model.
4. Call `invalidate()` on every input, selection, brief, evidence, access or review-check change, even on undo. Start a preview with `const attempt = history.preview(index)`. Render `attempt.value` using the product's own rules. Recheck `attempt.current()` after asynchronous work before using a result. Any newer preview, change or decision expires the attempt.
5. After a person checks the exact preview, call `attempt.shortlist(reason, basis)`. Use a nonempty, opaque string that changes with the record, actor scope, evidence, brief, host rules and rendered result. The attempt is single use. A shortlist has no authority to apply a change.
6. Recheck access and recompute the basis from current inputs in the host. Read `history.selection(index, freshBasis)`. A mismatch clears the selection. A match returns a copy of just the chosen value and reason. Use those in the existing review process. Invalidate on cancellation or a completed handoff. The host must check current evidence and allowed actions again under its own write controls.

Decisions and versions are copied on read. Keep them local to the editor. For a pilot, count revisions and passes locally and measure time to the first handoff. Avoid logging the wording or feedback. Dispose of the session when leaving the record. No call sends data, authorizes a user, checks facts or publishes content.

## Composing with other tools

A [staff helper](site-actions.md) lookup can supply the initial alternatives. A site that already has a review open can send the one selected correction into that review. Otherwise it can prepare a pending proposal. Keep every confirmation out of the tool list available to models. The history is mutable UI state, so never trust a client's selection or basis as a server-side approval.

## Choose examples for one request

The [local example](../examples/editorial-memory.mjs) uses `createDraftMemory({ product, brief })` from `@kontourai/directory/drafts`. Create one instance per authorized editor session and product brief. Use exact, nonempty scope keys. Keep the catalog and permissions in the host.

1. Offer a separate action to nominate an example, preference or rejection rule. Call `memory.nominate(reference)` with an opaque key for a specific version. Keep the returned symbol beside the editor's control. Repeating a nomination returns the same handle. Shortlisting, approval and feedback never nominate anything.
2. Start each request with no examples. Pass only handles the editor picked this time to `memory.forRequest(currentScope, picked)`. It returns distinct references in selection order. A different product or brief, an unknown handle or a withdrawn choice rejects the whole request. Resolve the references against the current authorized catalog. Never put user data, draft text or free-form feedback in the keys.
3. Call `memory.withdraw(handle)` to remove one nomination or `memory.invalidate()` to clear all, including on access or session changes. Invalidate the related draft preview too. Recheck the original picks and scope before dispatch and after asynchronous work. Discard stale results. Withdrawal cannot recall data already sent.

Only the host can supply reviewed material to a writer. The module keeps references in memory for this session and has no storage, network or training behavior.

## Measure review outcomes

Call `summarizeDraftFeedback(rows)` separately per product and reporting window. Supply one final row per reviewed contribution. Use `unchanged` for acceptance as written, `refined` for acceptance after editing, `pass` for a discretionary rejection, `unsupported` for insufficient evidence and `other` for remaining rejections. Count a contribution once even if revised repeatedly.

Supply whole nonnegative `reviewMs` and `corrections` (post-publication fixes). Update the original count when a correction arrives. Include all attempts in `costUsd`, allocating shared calls only once. The root package's `modelCost` can price usage. Use zero for known free work and null or omission for unknown spend.

The summary returns outcome counts, total accepted, rounded percent accepted across reviewed contributions, total review milliseconds and corrections, known USD subtotal and number of unpriced contributions. Cost per acceptance divides all spend, including rejections, by unchanged plus refined acceptances. It is null when any cost is unknown or nothing was accepted. An empty window has no acceptance percentage. Keep text, identifiers and individual records out of reporting.
