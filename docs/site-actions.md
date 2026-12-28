# One action for buttons, chat and agents

Start each capability with the host operation, its access check and its tests.
Register a small adapter in one [helper](../README.md#staff-helper). A button,
a typed question and an agent can now reach the same operation.

| Caller | Entry point | Result |
| --- | --- | --- |
| Site button | `call(context, name, input)` | Evidence or a preview |
| Chat | `ask(context, question, options)` | The same outcomes, with optional model routing |
| Agent | `list(context)` and `call`, or `agentEndpoint` | Permitted schemas and lookups or plans |
| Person reviewing a change | `confirm(context, name, input, revision)` | Fresh preview, refusal or committed result |

Run [the example](../examples/site-actions.mjs) with `node examples/site-actions.mjs`.
It exercises role filtering, chat without a model and two simultaneous confirmations.
The optional scope and apply-basis arguments require a build containing this change.

## Adding a tool

1. Derive the actor, tenant, assignment and resource from the current authenticated
   request. Recheck them on every call. Define `allowed` for discovery and execution.
   Keep authorization in the underlying service as well.
2. Use `look` for reads. Return small evidence cards and suggested next steps.
   Render plain text and validate links against host routes. Treat retrieved text
   as untrusted. Choose the minimum fields a model or outside agent may see.
3. Use `change` for writes. Give `createHelper` a `scope` callback returning a
   nonempty array of stable identifier strings or safe integers, for example
   `[tenantId, userId, role, resourceId, year]`. Include all relevant boundaries.
   Avoid secrets. Return the exact effects and destination in the plan, plus a
   private JSON-compatible `basis` such as a database revision.
4. Show the plan and a cancel option. Put confirmation behind a separate
   authenticated, same-origin human action. Keep it out of every agent tool list.
   A revision detects changes. It grants no permission and proves no human intent.
5. On confirmation the helper recomputes the plan and compares scope, tool, inputs,
   displayed plan and basis. A mismatch requires a fresh review. The third argument
   to `apply` is the basis from that server-side recheck. Compare it atomically in
   the write and record who acted. Plan again after conflicts. Use durable
   idempotency keys for external effects.

## Acceptance checks for each site

Test a disallowed role, cross-tenant request, altered input, changed evidence,
revoked session, stale preview and double submission. Verify no write occurs from
discovery, a lookup, a model response or cancellation. Exercise the same workflow
without a model. Keep high-impact actions in their existing dedicated review flows.
