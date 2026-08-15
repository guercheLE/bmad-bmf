# Backlog & Dependency Model

Mechanism for how the migration backlog is structured, sequenced, and validated. Schemas govern
shape: [`backlog-item.schema.json`](../skills/bmf-orchestrator/references/schemas/backlog-item.schema.json),
[`dependency.schema.json`](../skills/bmf-orchestrator/references/schemas/dependency.schema.json),
[`wave.schema.json`](../skills/bmf-orchestrator/references/schemas/wave.schema.json),
[`decision.schema.json`](../skills/bmf-orchestrator/references/schemas/decision.schema.json),
[`unknown.schema.json`](../skills/bmf-orchestrator/references/schemas/unknown.schema.json),
[`boundary.schema.json`](../skills/bmf-orchestrator/references/schemas/boundary.schema.json). Artifact
identity, versioning, and registry mechanics are defined once in
[artifact-protocol.md](../skills/bmf-orchestrator/references/shared/artifact-protocol.md) and not
repeated here. Produced by `bmf-plan`; consumed by `bmf-dependencies`, `bmf-schedule`,
`bmf-readiness`, `bmf-implement`, `bmf-validate` (see [artifact-model.md §2](artifact-model.md)).

## 1. Hierarchy

```
Program → Wave → Epic → Story → Task
```

- **Program**: the whole migration; not a schema-governed item, the root of `manifest.json`.
- **Wave** (`wave.schema.json`): a sequential release unit of complete Epics, closed by a
  mandatory milestone barrier. Wave 0 is always `kind: foundation`.
- **Epic**: a business capability or a genuine foundation concern — never a technical slice like
  "convert all .csproj". **Atomic to exactly one wave** (`wave` field, singular); a wave contains
  only complete epics, never a partial one.
- **Story**: a vertical increment of an epic's capability (`parent` = epic id).
- **Task**: the leaf unit of execution (`parent` = story id); the task DAG (§5) is the
  authoritative execution structure — dependency and scheduling logic ultimately resolves to task
  level even when a Story or Epic is used as shorthand for "all its tasks" (§6).

IDs are stable and hierarchical: `EPIC-003`, `STORY-003.002`, `TASK-003.002.004`. Numbering
segments carry positional meaning (epic.story.task) but IDs are never renumbered once committed —
allocation is centralized per artifact-protocol.md §5 / concurrency.md §5.

## 2. Item kinds

`backlog-item.schema.json` covers five `kind` values sharing one shape:

| kind | purpose |
| --- | --- |
| `epic` | Business capability or foundation concern |
| `story` | Vertical increment within an epic |
| `task` | Leaf execution unit |
| `spike` | Investigation for a genuine Unknown — never a container for fake certainty |
| `enabler` | Infrastructure/foundation work delivering no business capability directly |

Three additional registers sit alongside the hierarchy, each with its own schema and ID family,
referenced from backlog items but not part of the Program→Task tree:

- **ADR** — architecture decision records; produced by `bmf-architect`, referenced from Decision
  Register entries once `status: DECIDED` (`decision.schema.json` `adr` field).
- **Decision Register** (`decision.schema.json`, `DEC-*`) — decisions BMF must not make silently
  (frontend framework, scheduler tech, async-allowed, database target). BMF supplies ≥2 evaluated
  options with pros/cons/evidence and a `recommendation`; a human sets `decided_option`. Entries
  can `blocks` backlog item IDs — those items cannot enter Ready until `status: DECIDED`.
- **Unknown/Assumption register** (`unknown.schema.json`, `UNKNOWN-*` / `ASSUME-*`) — registered
  uncertainty. A `severity: high` Unknown **blocks its `blocks` list** until resolved; resolution
  is typed (`spike`, `human-input`, `measurement`, `external`) and, for the `spike` path, names the
  `SPIKE-*` task that resolves it. Never converted into fake certainty (DESIGN-BRIEF.md §11).

## 3. ID, sequence, and dependency_rank semantics

Three distinct fields answer three distinct questions — conflating them is the most common
backlog-modeling error:

| field | question it answers | who sets it | mutability |
| --- | --- | --- | --- |
| `id` | "which item, forever?" | centralized allocator (concurrency.md §5) | immutable once committed |
| `sequence` | "what human reading order within the parent?" | planner, at authoring time | editable pre-approval |
| `dependency_rank` | "what execution order does the DAG imply?" | scheduler, **after** DAG construction | read-only for agents |

`sequence` is cosmetic — it drives backlog document layout and is never used as the dependency
mechanism. `depends_on` (an array of item IDs) is the sole machine-semantic dependency reference on
an item; it is mirrored into typed edges in the dependency graph (§5) with `from`/`to`/`type`.
`dependency_rank` is a derived output: once `bmf-dependencies` builds the DAG, a topological rank is
computed and written back for reporting/visualization — agents must never propose or edit it, and it
must never be used as an input to scheduling (DESIGN-BRIEF.md §7). Getting this backwards (e.g. an
agent inferring order from `sequence`, or hand-setting `dependency_rank` to force an order) produces
a schedule the validator will reject as inconsistent with the DAG.

## 4. Foundation-first rule

Wave 0 (and any additional pre-business wave) is always `kind: foundation`, composed of Enablers
covering shared/infrastructure/enterprise concerns: logging, telemetry/observability,
configuration, authentication/authorization foundations, error handling, messaging/data-access
adapters, CI/CD, test harness, strangler routing, idempotency, correlation IDs
(DESIGN-BRIEF.md §2.2). A business-capability Epic carries an implicit `depends_on` edge to every
foundation Enabler its capability requires; the wave planner enforces the resulting constraint
structurally — **no business-capability epic is assigned a wave before its required foundation
enablers' wave has closed its milestone** (`wave.schema.json` `dependency_policy: barrier`,
scheduling.md). This is stronger than an ordinary dependency edge: it is checked at wave-assignment
time, not just at DAG-validation time, so a foundation gap surfaces as an unschedulable epic rather
than a silently-accepted backward reference.

## 5. Dependency edge types

`dependency.schema.json` types, with blocking defaults (DESIGN-BRIEF.md §7):

| type | blocking default | typical use |
| --- | --- | --- |
| `HARD` | true | Story B cannot start until Story A's output exists |
| `TECHNICAL` | true | shared library/interface must exist first |
| `DATA` | true | migration/backfill must complete before dependent reads |
| `ENVIRONMENT` | true | infra (queue, cert, connection string) must be provisioned |
| `MILESTONE` | true | dependent cannot start before a wave milestone closes |
| `DECISION` | true | dependent blocked on a Decision Register entry reaching `DECIDED` |
| `SOFT` | per planner | desirable ordering, not correctness-critical |
| `ORDERING` | per planner | sequencing preference with no technical cause |
| `BUSINESS` | per planner | stakeholder/release-driven preference |
| `RELEASE` | per planner | tied to an external release train, not internal correctness |

Every edge additionally carries `semantics: BLOCKS | PREFERRED_ORDER` (default `BLOCKS`).
**`BLOCKS`** is a scheduling constraint: the scheduler will not start `to` before `from` finishes.
**`PREFERRED_ORDER`** is advisory: the scheduler prefers the ordering when resources allow but does
not serialize independent work to enforce it (DESIGN-BRIEF.md §7 — "only hard-blocking types
constrain the schedule; `PREFERRED_ORDER` does not"). A `SOFT`/`ORDERING`/`BUSINESS`/`RELEASE` edge
is typically `PREFERRED_ORDER`; a planner may still mark one `BLOCKS` when the soft reason is, in
this program, non-negotiable (e.g. a `BUSINESS` edge tied to a contractual release date) — the
`blocking` boolean is the actual constraint the scheduler reads, `type` is why it exists. The
schedule validator flags **avoidable serialization**: a `PREFERRED_ORDER` edge treated as
`BLOCKS`, needlessly idling a resource on genuinely independent work (DESIGN-BRIEF.md §7).

## 6. Container dependencies expand to leaf tasks

An edge declared between Epics or Stories (a planner-level convenience — "Epic 004 depends on
Epic 003") is not itself schedulable; `bmf-dependencies` expands it to the task DAG before
validation: `depends_on` at container level becomes an edge from every leaf task with no
in-container predecessor in the source container to every leaf task with no in-container
predecessor in the target container (i.e., the container's "exit tasks" block the container's
"entry tasks"). The **task DAG is the authoritative execution structure** (DESIGN-BRIEF.md §7);
container-level edges are notation, not a second source of truth, and must always agree with what
the expanded task graph implies.

## 7. Forward-only invariants

For every edge `A → B` (A is `from`, prerequisite; B is `to`, dependent):

- `wave(A) ≤ wave(B)`
- if `wave(A) == wave(B)`, then `epic(A) ≤ epic(B)` (by epic sequence/number within the wave)
- a higher-numbered item **never** blocks a lower-numbered one

The validator **rejects** backward dependencies outright — it does not silently repair, reverse,
or drop them (DESIGN-BRIEF.md §7).

**Valid**: `EPIC-001` (Wave 0, Foundation: shared auth) → `EPIC-004` (Wave 1: Customer
Registration) — earlier wave to later wave. **Valid**: `EPIC-004` → `EPIC-005`, both Wave 1 —
same wave, ascending epic number. **Invalid**: `EPIC-005` (Wave 1) → `EPIC-002` (Wave 0) — a
Wave 1 epic cannot be a prerequisite for something already scheduled in Wave 0; this is rejected
at DAG-validation time regardless of whether the underlying business reason seems sound — the fix
is to re-sequence the items (move the true prerequisite earlier), not to force the edge through.
**Invalid**: `EPIC-004` → `EPIC-003`, both Wave 1 — descending epic number within the same wave is
rejected the same way even though both are in-wave.

## 8. Per-capability migration lifecycle

Nine stages, tracked per item via `lifecycle_stage`
(`discover|characterize|isolate|implement|verify|shadow|switch|observe|retire`). The planner
evaluates all nine for every capability but **not every capability needs every stage** — e.g. a
low-risk capability with no shared state may skip `shadow`.

```
DISCOVER → CHARACTERIZE → ISOLATE → IMPLEMENT → VERIFY → SHADOW → SWITCH → OBSERVE → RETIRE
```

| stage | what happens |
| --- | --- |
| DISCOVER | Capability boundary confirmed from recon/strategy artifacts |
| CHARACTERIZE | Legacy behavior frozen as golden-master fixtures (characterization tests) |
| ISOLATE | Boundary carved out behind a stable interface (strangler seam) |
| IMPLEMENT | Modern implementation built behind the seam |
| VERIFY | Unit/integration/contract/differential tests pass against the characterized behavior |
| SHADOW | Modern observes real input in production, produces no side effects, results compared (critical capabilities; DESIGN-BRIEF.md §3) |
| SWITCH | Ownership routed to the modern implementation |
| OBSERVE | Post-switch observation window; rollback stays live |
| RETIRE | Legacy path disabled, references removed, code deleted |

**Example story progression** for one capability, shown as the Story's tasks moving through
stages (a Story typically spans several of these; a Task usually maps to one):

1. `STORY-004.001` *Characterize Customer Registration* — `lifecycle_stage: characterize`.
   Produces golden-master fixtures (`fixtures/customer-registration/{input.json,database.sql,
   expected.json}`) from the legacy system.
2. `STORY-004.002` *Implement modern registration slice* — `lifecycle_stage: implement`. Builds
   the vertical slice behind the strangler seam defined at ISOLATE; depends_on
   `STORY-004.001` (`HARD`).
3. `STORY-004.003` *Differential validation* — `lifecycle_stage: verify`. Runs legacy vs. modern
   against the same fixtures, compares business-level observations only (never raw DB rows);
   depends_on `STORY-004.002` (`HARD`).
4. `STORY-004.004` *Switch ownership* — `lifecycle_stage: switch`. Flips the strangler route;
   depends_on `STORY-004.003` passing and, for a critical capability, a prior `shadow` stage
   story observing production input with no discrepancies.
5. `STORY-004.005` *Retire legacy registration path* — `lifecycle_stage: retire`. A Retirement
   Plan item (§10); depends_on `STORY-004.004` plus the OBSERVE window closing clean.

## 9. Migration Definition of Ready / Definition of Done

**Definition of Ready** (a migration story may enter a wave only once all present):

- Capability identified and traced to evidence
- Entry points enumerated
- Dependencies identified (including foundation prerequisites, §4)
- Database dependencies identified
- Integrations identified
- Characterization strategy defined
- Boundary defined (`boundary.schema.json` reference)
- Rollback strategy defined (`rollback` field)
- Acceptance criteria defined
- Unresolved decisions identified (open `DEC-*` entries listed, not silently assumed)

**Definition of Done** (a migration story may close only once all present):

- Implementation complete
- Unit tests pass
- Integration tests pass (Testcontainers, real infrastructure — DESIGN-BRIEF.md §3)
- Differential tests pass
- Observability in place (logging/telemetry on the modern path)
- Production validation complete (shadow or post-switch observation, as applicable)
- Ownership switched
- Rollback verified (rollback path actually exercised, not just documented)
- Legacy path disabled/retired

Both lists are the literal DoR/DoD from DESIGN-BRIEF.md §6; `bmf-readiness` checks DoR before wave
activation, `bmf-validate` checks DoD before a story is marked `done`.

## 10. Retirement plan items

Every legacy component identified in a Boundary's `legacy` block (entry points, services,
database objects, integrations) gets a corresponding **Retirement Plan** item
(`retirement-plan` artifact type, one per legacy component, produced by `bmf-plan`), sequenced
after its capability's SWITCH stage:

```
switch → observe → disable → remove references → delete
```

A capability's migration is not complete when the modern path works — it is complete when the
Retirement Plan item for every one of its legacy components reaches `delete`. The RETIREMENT gate
verifies nothing meaningful remains on the legacy path (DESIGN-BRIEF.md §5); the backlog validator
flags legacy components with no retirement item as an orphan (DESIGN-BRIEF.md §11).

## 11. Cross-references

- Item shape, field-level schema: `backlog-item.schema.json`.
- Edge shape, blocking semantics: `dependency.schema.json`.
- Wave/milestone mechanics, barrier enforcement: `wave.schema.json`, [concurrency.md §6](concurrency.md).
- Scheduler division of labor, Gantt/burn-up outputs: scheduling.md (DESIGN-BRIEF.md §7).
- Migration Slice (Boundary) content this lifecycle executes against: `boundary.schema.json`.
- Artifact identity, versioning, provenance for every item above: [artifact-protocol.md](../skills/bmf-orchestrator/references/shared/artifact-protocol.md).
- FACT/INFERENCE/RECOMMENDATION labeling for characterization findings feeding this backlog: [epistemics.md](../skills/bmf-orchestrator/references/shared/epistemics.md).
