# Pattern — Strangler Implementation (Routing / Ownership Introduction)

Implements the `strangler_mode` already selected by `bmf-strategy`
(`{bmf-skills-root}/bmf-strategy/references/strangler.md`) and the adapter already designed by
`bmf-architect` (`{bmf-skills-root}/bmf-architect/references/transitional.md` §1) for this boundary. This
pattern never re-decides the mode or the adapter shape — it introduces the code that makes an
already-designed seam real, and the loop's differential test (`../dev-loop.md` §3) verifies each
step before the next one runs.

## 1. Routing-mode introduction (web)

- Introduce the router at the composition root, not as per-page hacks. Start weight at 0% (dark
  launch): the modern path is deployed but receives no live traffic.
- Shift weight in explicit, versioned increments (feature flag/config, never a hardcoded
  constant), each increment gated on the prior increment's differential result staying `PASS`.
- Fallback-to-legacy on a modern-app error is explicit and itself tested — not an assumed
  side-effect of the router.

## 2. Scheduling-ownership introduction (services)

- Implement the ownership-claim mechanism (`{bmf-skills-root}/bmf-strategy/references/strangler.md` §3)
  as its own task, completed and tested *before* any business job moves — this is the
  duplicate-execution prerequisite (`guardrails.md` §7).
- New job registrations start claiming zero jobs (disabled); enable one job class at a time
  behind a flag. Correlation IDs are threaded end-to-end so shadow comparison and forensics can
  attribute execution to the right runner.

## 3. Capability mode (both together)

Route both mechanisms through the single capability adapter/ACL from `transitional.md` — never
duplicate business logic on both sides of that seam. Document translation responsibilities inline
(comment referencing the ADR/boundary id), not re-derived here.

## 4. Progression discipline

- Never jump straight to 100% weight or full ownership without a differential-passing checkpoint
  per increment, and — for critical capabilities — a shadow/observe window
  (`{bmf-skills-root}/bmf-characterize/references/differential.md` "Shadow mode").
- Progression state is versioned config, not a manual, undocumented production toggle.
- Rollback (weight back to legacy / ownership claim revoked) must be exercised at least once
  before the capability leaves this wave (`guardrails.md` §7 — rollback verified for DoD).

## 5. Consult

`bmf-pack-dotnet` for .NET-specific mechanics: routing (YARP, ASP.NET middleware, IIS URL
Rewrite) and ownership (`sp_getapplock`, Hangfire recurring-job disable, Quartz.NET trigger
pause).

## Output

Implementation artifact records: adapter/router config location, weight/ownership progression
plan, rollback-verified evidence. If this task also introduces a translation layer, its removal
item is tracked per `adapter-acl.md` §3, not restated here.
