# Pattern — Worker Migration (Windows Service → Modern Host)

Implements the scheduling-ownership strangler mode
(`{bmf-skills-root}/bmf-strategy/references/strangler.md` §1) for a workload already classified by
`bmf-recon`'s Windows Service analyst (`workload_class`) and given candidate mechanisms by
`bmf-architect`. This pattern implements the mechanism a `DEC-WORKER-*` decision selected, or the
still-open option set if not yet decided — it never chooses the mechanism itself
(`guardrails.md` §3).

## 1. Seam extraction (before any host change)

Extract the workload's business logic out of `OnStart`/timer-callback/queue-handler bodies into a
plain, host-independent class the modern host can call directly. This extraction is its own task,
completed and differentially tested (`../dev-loop.md`) **under the legacy host**, before the new
host is introduced — proving the extraction preserves behavior first. After extraction, the
legacy entry point becomes a thin adapter calling the extracted logic (`DESIGN-BRIEF.md` §2.5).

## 2. Duplicate-execution prerequisites (mandatory, `guardrails.md` §7)

Before the modern host may execute the same workload instance as legacy, idempotency keys and the
job-claim/ownership mechanism (per the boundary's selection) must exist and be tested — implement
and verify these as their own gating task. Correlation IDs are threaded through both hosts'
invocations of the extracted logic, for shadow comparison and forensics.

## 3. Modern host stands up (claims zero jobs)

The new host (Worker Service, Quartz.NET, Hangfire, etc.) runs the extracted logic but claims no
job instances initially — deployed dark, provably not competing for ownership yet.

## 4. Shadow run

Modern observes/executes against real or replayed trigger events while the ownership mechanism
keeps execution rights with legacy; compare outputs via the harness
(`../dev-loop.md` §3) using shadow mode's dual-read/single-write rule
(`{bmf-skills-root}/bmf-characterize/references/differential.md` "Shadow mode"). Exit only when the
divergence rate is under the agreed threshold over the recorded observation window — measured,
never asserted.

## 5. Ownership transfer

Flip the claim mechanism to grant modern ownership for one job class at a time, never all
workloads in one flip. Legacy's entry point stays deployed and able to reclaim ownership
(rollback) during the observation window (`guardrails.md` §7). Any regression observed →
revert the claim flag to legacy and re-open the gap as a task; never silently patch and continue.

## 6. Consult

`bmf-pack-dotnet` for `ServiceBase` extraction mechanics and Worker Service/Quartz.NET/
Hangfire/MassTransit setup specifics.

## Output

Implementation artifact: extraction diff summary (paths only), claim mechanism used + test
reference, shadow observation record, ownership-transfer record with rollback-verified flag.
