# Pause collection and handle a removal request

A publisher can ask you to stop automated reads while leaving a listing visible. Someone else may ask you to hide a single record. Keep those decisions separate. The [working example](../examples/permissions.mjs) exercises both in a fictional market.

## Use the register

Use Directory 0.27.0 or later. Construct `sourcePermissions(decisions, holds)` from trusted host storage. Use one register per tenant and product. Supply one current decision per stable source ID and use. Keep prior decisions in the host audit log. Call `check({ source, binding, use, now, item })` with the server clock in milliseconds immediately before each operation.

| Use | What to check |
| --- | --- |
| collect | Check the specific feed and method, scheduler eligibility, redirects and request policy. Stop running jobs separately. |
| publish | Check each displayed item, cached page, public API, search result and interactive card. |
| redistribute | Require a separate decision covering the partner and intended terms. Check publication too when the result will be public. |
| retain | Check stored captures and records against retention requirements. Escalate conflicts before deleting anything. |

A binding identifies the reviewed revision. Change it when the address, allowed data, method, audience or terms change. A decision carries an opaque reference, a review time and an allow or deny decision. Allowances require an exclusive end time. A denial remains until the host replaces it. Unknown, changed, future or expired grants cannot authorize a use. A positive result still needs the host's access and source controls. Never derive permission from a successful read.

## Resolve requests independently

- A pause blocks new collection for a source. Map every affected source and alias to a hold. It leaves previously published items visible.
- A suppression blocks publication and redistribution for a source or one item. Omitting the item in a request checks the entire batch. If that fails, check each item independently and exclude anything without permission. Apply the same suppression to equivalent IDs, alternate sources, scheduled exports and pending updates.
- A preservation hold sets `preserve` independently. Freeze disposal and seek review even if retention permission has expired. The result never orders deletion or grants access to preserved data.

Supply all open holds on every rebuild. They survive changes to the source binding. Close a case only after a verified decision. Keep the reference, requester verification, evidence, owner and timestamps in restricted storage. Pass only opaque IDs into the library. Rebuild the register after any change and invalidate derived caches. Enforce current decisions under the host's transaction or job controls. Treat invalid input or unavailable storage as a reason to withhold the operation.

For a registry correction, suppress the disputed record across the website and redistribution feeds, preserve evidence when required and continue checking unrelated records. Recheck the specific record after the next import. The register cannot authenticate a requester, decide a legal question or contact a publisher.
