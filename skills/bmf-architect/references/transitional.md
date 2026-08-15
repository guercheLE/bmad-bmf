# Transitional Architecture

The target architecture alone doesn't ship the program — capability-level strangler migration
(`DESIGN-BRIEF.md` §2.1) means legacy and modern coexist for most of the program's life. This
step designs *how* they coexist and *in what order* each capability moves, then closes the
ARCHITECTURE gate.

## 1. Migration boundary adapters

For every boundary recorded in `04-migration/boundaries.json` (produced by `bmf-strategy`, owned
there — read it, never rewrite it; enrich by creating new artifacts under
`artifacts/architecture/` that reference the boundary id as an input), design the concrete
adapter for its strangler mode:

- **Routing adapter** (web strangler mode) — the mechanism that sends specific routes/paths to
  the modern app while everything else still resolves to legacy (reverse proxy rule, YARP route,
  IIS URL Rewrite, gateway). Document the routing key (path prefix, host header, feature flag)
  and the fallback behavior on modern-app failure.
- **Scheduling / job-ownership adapter** (service strangler mode) — the mechanism that decides
  which runtime executes a given job on a given run: an ownership table, a distributed lock, or
  a feature-flagged scheduler registration. This is where the duplicate-execution protection
  prerequisite (`guardrails.md` §7) is designed — idempotency keys, job-claim records, or
  distributed locks must exist **before** ownership can be shared or transferred. State
  explicitly which mechanism a given workload will use, citing the candidate mechanism chosen
  for it in `03-target/options.md` (or noting the `DEC-WORKER-...` is still open, in which case
  the adapter design stays option-shaped too, not fixed).
- **Capability adapter** (capability strangler mode, the primary/umbrella mode) — the
  anti-corruption layer at the capability's edge: legacy calling into the modern implementation
  (strangler-forward) or modern calling into legacy (facade-back, for capabilities not yet
  migrated but consumed by an already-migrated one). Document translation responsibilities
  (contract mapping, error-shape mapping) and which direction applies per boundary.

Each adapter design is an architecture decision BMF is authorized to make (it does not choose
technology stack or business semantics) — write it directly into `03-target/architecture.md`;
give it its own ADR (`references/adr.md` §2) when it is the kind of structurally significant,
costly-to-reverse, cross-capability choice that section describes.

## 2. Coexistence topology

Document, per program (not per capability, unless capabilities diverge) how legacy and modern
run side by side during the transition:

- **Process/network topology** — same IIS app pool vs. separate service/process; how traffic
  reaches each; whether the modern app is reachable directly or only through the routing adapter.
- **Data coexistence** — under `bmf_database_strategy: preserve` (the common case), both systems
  read/write the same schema; call out any table/column the modern app must not touch until a
  named capability's cutover (owned by that capability's boundary), and any shared-state race
  the job-ownership adapter must close. Under `modernize`, state that data coexistence is a
  `DEC-DATABASE-...`-gated concern and describe the *interim* topology only (dual-write, CDC
  bridge, or "no interim — cutover is atomic per capability") as evaluated options, not a choice.
- **Messaging bridge** (if any capability's boundary crosses a queue) — how events/messages
  produced by legacy reach a modern consumer and vice versa during the coexistence window.

Render the topology as a Mermaid diagram in `03-target/architecture.md`:

```mermaid
flowchart LR
    subgraph Legacy[Legacy System]
        L1[ASP.NET WebForms]
        L2[Windows Service]
    end
    subgraph Boundary[Strangler Boundary — adapters]
        R[Routing Adapter]
        J[Job-Ownership Adapter]
        C[Capability Adapter / ACL]
    end
    subgraph Modern[Modern System]
        M1[Capability Slice: Application Boundary]
        M2[Shared Domain]
        M3[Shared Infrastructure]
    end
    L1 --> R --> M1
    L2 --> J --> M1
    M1 --> C --> L1
    M1 --> M2 --> M3
```

Adjust nodes to the actual boundaries and adapters found — this is a template, not a fixed
diagram.

## 3. One-axis-of-change sequencing

Per `DESIGN-BRIEF.md` §2.4: runtime migration → prove behavior → stabilize → architectural
modernization → infrastructure modernization, one axis at a time, never bundled. For every
capability entering the migration, produce a sequencing row:

| Capability | Axis 1: Runtime | Axis 2: Architecture | Axis 3: Infrastructure | Notes |
| --- | --- | --- | --- | --- |
| Order Processing | .NET Framework → net10.0, same DB/ORM, same UI | Deferred — Wave N+2 at earliest, after shadow-validated | Deferred — out of program scope unless a Decision Register entry adds it | Axis 2/3 are explicitly *not* bundled with Axis 1's wave |

Rules to enforce while filling this table:

- A capability's Axis 1 (runtime) migration must complete and be behaviorally validated
  (differential/shadow, per the testing strategy) before Axis 2 (architectural modernization —
  e.g. adopting the VSA slice shape, splitting a god-class) is scheduled for that same
  capability.
- Axis 2 must stabilize before Axis 3 (infrastructure — hosting model, containerization, cloud
  target) is scheduled.
- Axes deferred beyond the current program's wave plan are stated as deferred, not silently
  dropped — they become a note in `03-target/architecture.md`, and if they carry a real decision
  (e.g. "should this ever move to containers?") they become their own `DEC-...` entry rather than
  an assumption.
- This table is advisory input to `bmf-plan`/`bmf-dependencies`, which turn it into epics and
  `ORDERING`/`TECHNICAL` dependency edges — this skill does not write `.model/backlog.json` or
  `dependencies.json` itself.

## 4. Output & the ARCHITECTURE gate

Write/update `03-target/architecture.md` (adapters, topology diagram, sequencing table),
`03-target/principles.md` (hosts-trigger-use-cases, VSA-inside-Clean-Architecture, one-axis-of-
change — stated once here as program principles, referenced elsewhere rather than repeated), and
any new `artifacts/architecture/*` (adapter/topology artifacts, ADRs), each registered per
`{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/artifact-ref.schema.json` with
`producer.agent: migration-architect`, `producer.workflow:
bmf-architect`, and `inputs` citing the boundary/capability/evidence artifacts they rest on.

Then write one gate record to `gates/` conforming to
`{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/gate.schema.json`:

- `gate: ARCHITECTURE`, `phase: planning`.
- `status: PASS` — target + transitional architecture fully described; no adapter or topology
  question is blocked on an open decision.
- `status: CONCERNS` — architecture is described but rests on an assumption or an open
  `ARCHITECTURAL_DECISION_REQUIRED`/`BUSINESS_DECISION_REQUIRED` that doesn't yet block
  description (list each as a `warning`, cite the `DEC-...` id); requires
  `concerns_acknowledged_by` before the orchestrator advances to `bmf-plan`.
- `status: FAIL` — an open `HUMAN_DECISION_REQUIRED` entry (or missing boundary/capability input)
  makes the coexistence topology or adapter design impossible to state — list as
  `blocking_findings`, cite the blocking `DEC-...`/`UNKNOWN-...` id, and stop; do not guess past
  it (`epistemics.md` §4).

`approved_artifacts` lists every `03-target/*` and `artifacts/architecture/*` id produced this
run. Return the structured findings block (`artifact-protocol.md` §4) with `GATE: ARCHITECTURE
<status>` — never gate content inline beyond the block.
