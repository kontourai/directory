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
