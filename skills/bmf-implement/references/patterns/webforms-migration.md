# Pattern — WebForms Migration

Applies to a capability whose legacy entry points are `.aspx`/`.ascx`/`.master`
(`bmf-recon`'s WebForms analyst evidence) migrating to a modern web host, using the routing
strangler mode (`strangler-implementation.md` §1).

## 1. Capability extraction from code-behind

Code-behind (`.aspx.cs`) typically mixes UI event handling with business logic. Extract the
business logic into a host-independent application-layer method the modern endpoint can call
directly — the same discipline `worker-migration.md` §1 applies to services. This extraction is
its own task, differentially tested (`../dev-loop.md`) under the legacy WebForms host, before the
modern endpoint exists.

ViewState/session/Page-lifecycle-dependent state is a signal, not an obstacle: document any
behavior that genuinely depends on WebForms lifecycle semantics (postback state, control-tree
events) as an explicit finding — it may be hidden business logic (a workflow step) needing its
own characterization target, not just a page detail. Escalate as `UNKNOWN-*`
(`epistemics.md` §4) rather than guess if the fixture didn't cover it.

## 2. Endpoint / UI replacement

The new endpoint (API + modern UI, frontend framework per the resolved `DEC-FRONTEND-*` — never
assumed here, `guardrails.md` §3) calls the extracted logic directly. Verify UI-level behavior
(validation messages, redirect targets, error pages) against the business-level observation the
fixture captures, plus any UI-specific acceptance criteria on the story. Hosts stay thin
(`DESIGN-BRIEF.md` §2.5): the endpoint is an adapter over the extracted logic, never a place to
re-implement business rules.

## 3. Strangler routing introduction

Route this capability's paths through the routing adapter (`strangler-implementation.md` §1)
starting at 0% weight; increase only after the extracted logic's differential test passes and,
for critical capabilities, after a shadow/observe window
(`{bmf-skills-root}/bmf-characterize/references/differential.md`). Fallback to the legacy WebForms page on
a modern-endpoint error is explicit and tested, never assumed.

## 4. Consult

`bmf-pack-dotnet` for WebForms-specific code-behind extraction patterns, ViewState/session
semantics, and IIS/YARP routing mechanics.

## Output

Implementation artifact: extraction diff summary, new endpoint/UI location, routing weight state,
any lifecycle-dependent-behavior findings raised as `UNKNOWN-*`/new `CHAR-TARGET-*` candidates.
