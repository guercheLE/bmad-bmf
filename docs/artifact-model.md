# BMF Artifact Model — Taxonomy & Flows

Mechanism for *how BMF's 24 artifact types move through the pipeline*: who produces what, who
consumes it, how the registry versions and supersedes entries, and what a registry row actually
looks like. The protocol itself — identity rules, registry entry shape, context manifests, the
15 concurrency rules — is defined once in
[artifact-protocol.md](../skills/bmf-orchestrator/references/shared/artifact-protocol.md) and is
not repeated here. See also [MODULE-SPECIFICATION.md §7–8](MODULE-SPECIFICATION.md) and the type
enum in
[artifact-ref.schema.json](../skills/bmf-orchestrator/references/schemas/artifact-ref.schema.json).

## 1. Two ID namespaces

Every registry row's `id` matches `ART-<FAMILY>-<seq>` (enforced by the schema's
`^ART-[A-Z]+-[0-9]+$` pattern) — this is the **provenance ID**, used for registry lookup,
`inputs`, and `supersedes`.

Backlog-hierarchy and register items additionally carry a **domain ID** in their own family —
`EPIC-003`, `STORY-003.002`, `TASK-003.002.004`, `SPIKE-017`, `DEC-001`, `UNKNOWN-014`,
`EVID-00127` — allocated the same way (centralized, immutable once committed) but used for the
identifiers that appear *inside* artifact content: dependency-graph edges, wave/epic assignment,
the Decision Register, the Unknowns register. A single `backlog-item` registry row
(`ART-BACKLOG-0091`) locates the file slice that defines `EPIC-003`; the dependency-graph
references `EPIC-003`, not `ART-BACKLOG-0091`. Content schemas for these domain objects
(`backlog-item.schema.json`, `decision.schema.json`, `unknown.schema.json`, `evidence.schema.json`,
`dependency.schema.json`, `wave.schema.json`, `milestone.schema.json`, `schedule.schema.json`,
`boundary.schema.json`, `capability.schema.json`, `gate.schema.json`) govern the *body*;
`artifact-ref.schema.json` governs the *registry pointer* to that body, for every type.

## 2. Type vocabulary

All 24 named types + `other`, with the producing skill and the primary consumers. "Cross-cutting"
types can be emitted by any phase skill, not just the one listed.

| type | produced by | consumed by |
| --- | --- | --- |
| `evidence` | bmf-recon, bmf-characterize | bmf-strategy, bmf-architect, bmf-plan (traceability), bmf-validate (differential baselines) |
| `system-model` | bmf-recon | bmf-strategy, bmf-architect |
| `capability-map` | bmf-strategy | bmf-architect, bmf-plan, bmf-schedule (capability burn-up) |
| `capability` | bmf-strategy | bmf-plan (epic derivation), bmf-dependencies, bmf-schedule |
| `boundary` | bmf-strategy (post-architecture) | bmf-plan (migration-slice derivation), bmf-implement |
| `architecture-option` | bmf-architect | Decision Register (human choice), bmf-architect itself |
| `architecture-decision` | bmf-architect | bmf-strategy (boundary), bmf-plan, bmf-implement |
| `strategy` | bmf-strategy | bmf-architect, bmf-plan |
| `characterization-plan` | bmf-characterize | bmf-implement (differential harness), bmf-validate |
| `backlog-item` | bmf-plan | bmf-dependencies, bmf-schedule, bmf-readiness, bmf-implement, bmf-validate |
| `migration-slice` | bmf-plan (one per capability) | bmf-implement, bmf-validate, bmf-cutover |
| `dependency-graph` | bmf-dependencies | bmf-schedule |
| `wave-plan` | bmf-schedule | bmf-readiness, bmf-implement, bmf-validate (milestone) |
| `schedule` | bmf-schedule (`bmf-schedule.mjs`) | bmf-readiness, reports |
| `retirement-plan` | bmf-plan (per legacy component) | bmf-retire |
| `implementation` | bmf-implement | bmf-validate |
| `test-result` | bmf-implement, bmf-validate | bmf-validate (milestone gate), bmf-cutover (shadow evidence) |
| `cutover-record` | bmf-cutover | bmf-retire, reports |
| `gate-result` | every phase skill at its exit gate; bmf-validate at MILESTONE | bmf-orchestrator (state transition), RECOVERY |
| `decision` | bmf-architect, bmf-strategy, any skill raising a Decision Register entry | downstream skills, human approval |
| `unknown` | any analysis skill | bmf-plan (Spike creation), RECOVERY |
| `assumption` | any skill making an Assumed-class claim | bmf-validate, gate reviewers |
| `risk` | bmf-recon, bmf-characterize, bmf-strategy (algorithmic scoring) | bmf-plan, bmf-schedule (risk-weighted sequencing), reports |
| `report` | bmf-orchestrator synthesis (`reports/*.md`) | humans |
| `other` | uncommon; no fixed producer | — |

`bmf-pack-dotnet` produces no registry artifacts. It contributes detection signatures and
migration patterns that `bmf-recon` and `bmf-implement` load as reference data — pack content is
never itself an `ART-` row.

## 3. Progressive-context pipeline

Each stage's artifacts declare the prior stage's artifacts in `inputs`, so the registry's
`inputs` graph *is* the provenance chain — any downstream artifact can be traced back to the
evidence that justified it.

```mermaid
flowchart LR
    EV["evidence\n(bmf-recon,\nbmf-characterize)"] --> SM["system-model\n(bmf-recon)"]
    SM --> CM["capability-map\n(bmf-strategy)"]
    CM --> BM["boundary\n(bmf-strategy)"]
    SM --> AR["architecture-decision\n(bmf-architect)"]
    AR --> BM
    BM --> BL["backlog-item\n(bmf-plan)"]
    BL --> DG["dependency-graph\n(bmf-dependencies)"]
    DG --> WV["wave-plan\n(bmf-schedule)"]
    WV --> SC["schedule\n(bmf-schedule)"]
    SC --> PL["report: migration-plan\n(bmf-orchestrator)"]
```

Notes on the chain:

- **Architecture sits before Boundary, after Strategy.** `capability-map` (STRATEGIZE) is
  produced before `architecture-decision` (ARCHITECT); `boundary` (BOUNDARIES) is produced after
  both, because a migration slice's shape depends on the chosen target architecture. `bmf-strategy`
  is invoked twice in the state machine — once for capability mapping, once (after ARCHITECT) for
  boundaries — per [DESIGN-BRIEF.md §12](DESIGN-BRIEF.md).
- **`characterization-plan` runs alongside, not strictly before, `system-model`.** CHARACTERIZE
  follows ANALYZE in the state machine but its evidence feeds `capability-map` and later
  `migration-slice` testing requirements, not the system model itself.
- **The pipeline terminates in a `report`, not a schema type of its own.** `reports/migration-plan.md`
  synthesizes `wave-plan` + `schedule` + `backlog-item` into the human-facing plan; it is the
  `report`-typed artifact consumed at READINESS and by humans, not a new pipeline stage.
- **Execution-phase types are consumers, not pipeline stages.** `implementation`, `test-result`,
  `cutover-record`, `retirement-plan` all trace their `inputs` back into this chain
  (typically a `backlog-item` and a `migration-slice`) but sit downstream of PLAN, inside the
  per-wave IMPLEMENT → VALIDATE → MILESTONE loop and the CUTOVER/RETIREMENT states.
- **`gate-result`, `decision`, `unknown`, `assumption`, `risk` are cross-cutting.** They attach to
  whichever stage produced them (via `inputs`) but are not stage nodes themselves — a `gate-result`
  can supersede a phase's own output on RECOVERY (§4).

## 4. Versioning & supersede flows

Two distinct mechanisms, both defined in
[artifact-protocol.md §2](../skills/bmf-orchestrator/references/shared/artifact-protocol.md):

**(a) In-place version bump — same ID, pre-approval.** While an artifact is `draft` or `review`,
edits increment `version` on the same ID using optimistic concurrency (rule 5: read `v2`, submit
`expected_version: 2`; `CONFLICT` → reload/rebase/retry). This is the normal DRAFT→REVIEW→VALIDATED
authoring loop within one skill's synthesis step — no new ID, no `supersedes` entry.

**(b) Supersede — new ID, post-approval.** Once `status: approved`, an artifact is canonical and
immutable (rule 3). A revision after approval — a RECOVERY cycle, new evidence invalidating a
prior decision, a re-run of a phase — allocates a **new** registry ID whose `supersedes` array
names the old one(s). The synthesis step then flips the old row's `status` to `superseded`; it is
never deleted (history must survive — teams' decisions change as they learn).

Rule of thumb: **draft/review churn stays on one ID; anything that revises an approved artifact
gets a new ID.** This keeps every canonical artifact's history linear and auditable without ever
mutating a committed row.

## 5. Worked registry entries

**Evidence, produced by bmf-recon** — leaf node, no `inputs`:

```yaml
id: ART-EVID-0182
type: evidence
version: 1
status: approved
location: { file: artifacts/evidence/dotnet-inventory.md, start_line: 640, end_line: 712 }
producer: { agent: recon-dotnet-analyst, workflow: bmf-recon }
inputs: []
supersedes: []
hash: 9f2c...a1
created_at: 2026-02-03T10:14:00Z
```

**Capability, produced by bmf-strategy** — `inputs` trace back through system-model to evidence:

```yaml
id: ART-CAP-0031
type: capability
version: 1
status: validated
location: { file: artifacts/capabilities.md, start_line: 88, end_line: 145 }
producer: { agent: capability-planner, workflow: bmf-strategy }
inputs: [ART-SYSTEM-0004, ART-EVID-0182, ART-EVID-0201]
supersedes: []
hash: 5b7e...c4
created_at: 2026-02-10T09:30:00Z
```

**Architecture decision, revised on RECOVERY** — new ID supersedes the prior approved one; the
old row's `status` becomes `superseded` (not shown — it lives at `ART-ARCH-0038`):

```yaml
id: ART-ARCH-0042
type: architecture-decision
version: 1
status: approved
location: { file: artifacts/architecture.md, start_line: 418, end_line: 476 }
producer: { agent: migration-architect, workflow: bmf-architect }
inputs: [ART-SYSTEM-0004, ART-CAP-0031, ART-EVID-1182]
supersedes: [ART-ARCH-0038]
hash: 71ad...9e
created_at: 2026-02-14T15:02:00Z
```

## 6. Registry mechanics (pointer, not policy)

Allocation, locking, atomic writes, and the `required`/`optional`/`excluded` context-manifest
contract that governs *when* consumers pull which of these types are protocol concerns —
see [artifact-protocol.md §2, §5, §6](../skills/bmf-orchestrator/references/shared/artifact-protocol.md)
and the output tree at
[output-tree.md](../skills/bmf-orchestrator/references/shared/output-tree.md). This document only
fixes the taxonomy (§2) and the flow (§3–4) that every skill's `references/` briefs point back to
instead of restating.
