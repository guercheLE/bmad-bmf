# Technology Packs

Expands [MODULE-SPECIFICATION.md §28](MODULE-SPECIFICATION.md#28-extensibility-technology-packs)
and [DESIGN-BRIEF.md §1](DESIGN-BRIEF.md#1-identity). BMF's core (state machine, gates, backlog
model, dependency/scheduling engine, artifact protocol) is technology-neutral by construction —
it never encodes a source or target stack. A **Technology Pack** is the only place
stack-specific knowledge lives. This document is the pack contract: what a pack must contribute,
how it stays subordinate to the core, how it packages as a skill, and how phase skills consult
it — with `bmf-pack-dotnet` as the worked reference implementation.

## 1. What a pack contributes

Every pack ships exactly five kinds of reference content, no more:

| Contribution | Consumed by | Shape |
| --- | --- | --- |
| **Detection signatures** | `bmf-recon` analysts (DISCOVER/RECON) | File-glob and content patterns → technology/framework claims, each tagged with the deterministic command family that produced it (same evidence discipline as [architecture.md §4](architecture.md#4-code-intelligence-layer-deterministic-digestion)) |
| **Migration patterns** | `bmf-strategy` (boundary shaping), `bmf-architect` (target options), `bmf-implement` (`migration-dev`) | Known source-construct → target-construct mappings (e.g. WebForms code-behind event handler → controller action), each with applicability conditions and known gotchas — never a single prescribed rewrite |
| **Workload → mechanism mapping tables** | `bmf-recon`'s `windows-service-analyst` (classification), `bmf-architect`'s `migration-architect` (options synthesis) | Workload classification → candidate mechanisms, each with reasons and constraints — §5 is the canonical example |
| **Test recipes** | `bmf-characterize`, `bmf-architect`'s `testing-architect` | Stack-specific Testcontainers topology, fixture conventions, and characterization harness patterns that extend (never replace) the technology-neutral `testcontainers-recipes.md` base |
| **Characterization recipes** | `bmf-characterize` | How to freeze behavior for stack-specific surfaces (e.g. ViewState-dependent WebForms postbacks, WCF SOAP fault shapes) that a generic HTTP characterization approach would miss |

A pack contributes **reference data**, not logic. It does not add gates, schemas, backlog item
types, dependency types, or state-machine states — those are fixed by
[DESIGN-BRIEF.md §4-7](DESIGN-BRIEF.md) and never extended per-pack.

## 2. Subordination to the neutral core

A pack may never:

- introduce a new gate, lifecycle state, artifact type, or schema — it fills existing schema
  fields (e.g. `ART-DOTNET` findings use the same `evidence.schema.json` shape as any other
  finding) with stack-specific content
- prescribe the single "correct" target technology where [guardrails.md §3](../skills/bmf-orchestrator/references/shared/guardrails.md) reserves the
  decision for a human (frontend, scheduler/worker, database engine) — a pack widens or narrows
  the *candidate set* with reasons, it never collapses it to one option
- write to the registry directly — packs are reference material only; per
  [artifact-model.md](artifact-model.md#2-artifact-taxonomy), `bmf-pack-dotnet` produces no
  `ART-` rows. Findings that *use* pack content are still authored, versioned, and gated by the
  phase skill that consults it
- bypass the read-only discipline of analysis phases ([guardrails.md §1](../skills/bmf-orchestrator/references/shared/guardrails.md))
- be required for BMF to function: with no pack active, DISCOVER/RECON still run — the neutral
  core degrades to generic inventory and generic candidate mechanisms, never a hard failure

This makes packs additive and swappable: removing a pack narrows detected specifics, it never
breaks the state machine.

## 3. Pack-as-skill packaging

A pack installs as an ordinary BMad skill — `bmf-pack-dotnet` per
[DESIGN-BRIEF.md §12](DESIGN-BRIEF.md#12-module-structure-bmad-v6-conventions--verified-against-bmad-builder), because the installer only copies
`skills/` subdirectories containing a `SKILL.md`; a pack has no other valid home. Layout:

```
skills/bmf-pack-<name>/
├── SKILL.md                              # short: what this pack covers, routing per consumer phase
└── references/                           # actual .NET pack layout (the reference example):
    ├── detection.md                      # deterministic signatures → evidence (recon)
    ├── migration-map.md                  # component mapping + ordering rules (strategy/architect)
    ├── workload-mechanisms.md            # workload class → mechanism options (strategy/architect)
    ├── wcf-asmx.md                       # high-risk domain depth (strategy/architect)
    ├── hosting-deployment.md             # hosting/routing/coexistence options (architect)
    ├── data-access.md                    # EF6→EF Core / ADO.NET / transactions (characterize/validate)
    └── testing-recipes.md                # extends the technology-neutral base, doesn't fork it
```

A pack skill carries **no gate** (`module-help.csv` phase column: `anytime`) — it is loaded
implicitly whenever another phase skill's context manifest requires pack content, or explicitly
via "load the .NET pack". It has no artifact I/O of its own (per §2); its trigger is
detection, not user request, in the common case.

## 4. How phase skills consult the active pack

Activation is **automatic and evidence-driven**, not a config toggle: `bmf-recon`'s
`repository-analyst` runs cheap static inventory first (per
[agents.md §4](agents.md#4-reconnaissance-analysts--phase-bmf-recon-gate-recon)); if that
inventory matches a pack's detection signatures (e.g. `.csproj`/`packages.config` present →
`bmf-pack-dotnet`), the orchestrator adds that pack's `references/` to the context manifest of
every subsequent specialist that needs it. Multiple packs may be active simultaneously (e.g. a
.NET pack for application code and a database-only pack for a shared SQL Server estate) — packs
are additive per surface, not mutually exclusive.

Consultation is always **read reference, produce evidence-backed finding**:

```
bmf-recon/windows-service-analyst
  reads   bmf-pack-dotnet/references/workload-mechanism-map.md   (candidate mechanisms + reasons)
  reads   EVID-* (ServiceBase implementation, OnStart/timer signals)      (facts)
  writes  ART-SERVICE finding: workload classification + candidate options, never a final pick
```

`bmf-architect`'s `migration-architect` later turns that finding into `ART-ARCH` options and a
Decision Register entry (`DEC-xxx`, status `HUMAN_DECISION_REQUIRED`) per
[guardrails.md §3](../skills/bmf-orchestrator/references/shared/guardrails.md) — the pack never
makes the choice, at either layer. `bmf-implement`'s `migration-dev` consults migration patterns
only after that Decision Register entry is `APPROVED`; it does not front-run an undecided choice.

## 5. The .NET pack (`bmf-pack-dotnet`) — scope summary

First and reference-implementation pack. Source stack: .NET Framework (WebForms, ASP.NET MVC/
Web API, Windows Services, WCF/ASMX, ADO.NET/EF6, IIS hosting, SQL Server). Target: modern .NET
(`bmf_target_framework`, default `net10.0`). Detection signatures center on `.csproj`/
`packages.config` shape, `System.Web` references, `ServiceBase` subclasses, `.aspx`/`.asmx`
markup, and `web.config`/`app.config` transforms — the same command families already fixed in
[architecture.md §4.2](architecture.md#42-v01-concrete-commands-net-pack). Pattern references
cover WebForms (page/code-behind → controller/component), WCF/ASMX (SOAP contract → API/
messaging contract, preserving external behavior), and Windows Services (see §6). It does not
prescribe a frontend framework or a scheduler technology — see §2.

## 6. Canonical example: workload classification → candidate mechanisms

The `windows-service-analyst` classifies each legacy service/scheduled workload against eight
categories fixed in [DESIGN-BRIEF.md §11](DESIGN-BRIEF.md#11-epistemics--guardrails). For each,
`bmf-pack-dotnet/references/workload-mechanism-map.md` lists **candidate** target mechanisms —
options with reasons and constraints, never a forced answer; the final pick is a Decision
Register entry, made by a human.

| Workload | Candidate mechanisms | Why it's a candidate | Constraint to weigh |
| --- | --- | --- | --- |
| **SCHEDULED** (cron-like, e.g. nightly batch) | Quartz.NET; Hangfire; K8s CronJob; Azure-native (Functions Timer) | Quartz.NET: mature in-process cron + misfire policy. Hangfire: dashboard + storage-backed retry, low adoption cost. K8s CronJob: infra-level, language-agnostic, no in-app scheduler dependency. Azure-native: no infra to run if already on Azure. | Needs missed-run recovery and a distributed lock if more than one instance can run (duplicate-execution protection, [DESIGN-BRIEF.md §3](DESIGN-BRIEF.md#3-testing-strategy)) |
| **EVENT-DRIVEN** (react to a domain event) | MassTransit+RabbitMQ; Azure-native (Service Bus topics/Event Grid) | MassTransit: broker-agnostic pub/sub abstraction, strong saga support if the reaction is multi-step. Azure-native: no broker to operate if already on Azure. | Event contract versioning; at-least-once delivery implies the handler must be idempotent |
| **QUEUE-DRIVEN** (competing consumers on a queue) | MassTransit+RabbitMQ; Azure-native (Service Bus queues); Worker Service (`BackgroundService` hosting a queue client) | MassTransit/Azure-native: built-in retry, dead-lettering, concurrency control. Worker Service: minimal footprint when the queue client library already exists and no broker abstraction is needed. | Ordering guarantees if the legacy consumer relied on FIFO |
| **POLLING** (interval poll of DB/file share) | Worker Service; Quartz.NET; K8s CronJob | Worker Service: direct structural successor to a `ServiceBase` polling loop. Quartz.NET: adds cron expressiveness and misfire handling the legacy loop lacked. K8s CronJob: viable only if the poll can collapse to a bounded periodic invocation rather than a persistent loop. | Poll interval vs. staleness tolerance; concurrent-run protection |
| **LONG-RUNNING** (always-on background processing) | Worker Service; Temporal; MassTransit+RabbitMQ | Worker Service: lowest-friction successor for a continuously running `ServiceBase`. Temporal: adds durability/replay if the process must survive restarts mid-operation. MassTransit: recast as continuous queue consumption if the "long-running" behavior is really steady-state message processing. | Restart/resume semantics — what state must survive a process crash |
| **WORKFLOW** (multi-step, long-lived, needs durability/compensation) | Temporal; Azure-native (Durable Functions orchestrations); MassTransit (saga) | Temporal: purpose-built for durable, versioned, retryable workflows. Durable Functions: no separate workflow engine to operate if already on Azure. MassTransit saga: fits when the workflow is really a sequence of already-adopted queue messages. | Versioning/migration of in-flight workflow instances during rollout |
| **STARTUP-SHUTDOWN** (app lifecycle hooks, e.g. `OnStart`/`OnStop`) | Worker Service (`IHostedService.StartAsync`/`StopAsync`) | Structural 1:1 mapping from `ServiceBase.OnStart`/`OnStop` — the only mechanism in this set built for lifecycle hooks specifically. | Graceful-shutdown timeout must match orchestrator (K8s `preStop`, systemd) expectations |
| **HOUSEKEEPING** (cleanup, log rotation, cache eviction) | Hangfire; Quartz.NET; K8s CronJob; Azure-native | Hangfire: recurring-job dashboard + automatic retry suits low-stakes maintenance jobs. Quartz.NET/K8s CronJob/Azure-native: same tradeoffs as SCHEDULED — housekeeping is usually schedule-shaped. | Usually low risk; still needs idempotency if a run can overlap the next |

Every candidate list here is a starting point a pack ships, not a ceiling — `migration-architect`
may add or discard candidates per capability based on evidence (e.g. an existing RabbitMQ
estate raises MassTransit's weight; an Azure-only shop discounts Temporal's operational cost).

## 7. Roadmap packs

Per [MODULE-SPECIFICATION.md §34](MODULE-SPECIFICATION.md#34-roadmap) (0.4+), one pack skill
each, same five-contribution contract as §1:

| Pack | Scope (indicative, refined at authoring time) |
| --- | --- |
| **Java/Spring** | Java EE/Spring MVC → Spring Boot; Quartz (Java)/Spring `@Scheduled` workload mechanisms; JPA/Hibernate data-access patterns; Testcontainers recipes already idiomatic in this ecosystem |
| **PHP** | Legacy PHP (procedural or old-framework) → modern PHP (Laravel/Symfony) or a decided target; cron-driven workload patterns; Composer/dependency signatures |
| **Python 2→3** | Syntax/stdlib migration signatures (`2to3`-class detection), WSGI/framework-specific patterns (Django/Flask versions), `celery`/cron workload mechanisms |
| **Database-only** | No application runtime migration — schema/engine modernization patterns, stored-procedure-to-application-code boundary analysis, applies alongside any application-layer pack |
| **Infrastructure** | Hosting/deployment modernization (on-prem IIS → containers/orchestration) independent of application language — pairs with any application-layer pack |

Each new pack is additive: it does not touch the core, the .NET pack, or any other installed
pack. A repository may have more than one active pack (§4).

## 8. Authoring contract for a new pack

To add `bmf-pack-<name>`: (1) write detection signatures as deterministic command/pattern pairs
in the same style as [architecture.md §4.2](architecture.md#42-v01-concrete-commands-net-pack) —
no LLM-guessed structure; (2) write migration patterns as source-construct → target-construct
tables with applicability conditions, mirroring §6's options-with-reasons shape wherever a
target technology choice is involved; (3) write (or extend) a workload → mechanism map only if
the stack has scheduled/background workloads distinct from `bmf-pack-dotnet`'s; (4) extend, don't
fork, the technology-neutral `testcontainers-recipes.md` and characterization approach; (5) add
one `module-help.csv` row (phase `anytime`, no gate) and reference the pack from
`bmf-recon`'s detection step so activation stays automatic per §4.
