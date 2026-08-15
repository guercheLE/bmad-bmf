# BMF — Brownfield Modernization Framework: Module Specification

Version 0.1.0 · Repository: `guerchele/bmad-bmf` · Module code: `bmf`

This specification is the contract for the BMF module. Detailed mechanics live in the
referenced documents; where any document conflicts with [DESIGN-BRIEF.md](DESIGN-BRIEF.md),
the brief wins.

## 1. Purpose & Scope

BMF analyzes, plans, schedules, implements, validates, and retires **large brownfield
modernization/migration programs** where the existing system is the source of truth and
behavioral preservation is a primary constraint. Covered transformations: .NET Framework →
modern .NET, WebForms → modern web stack, ASP.NET → ASP.NET Core, Windows Services →
Workers/services, WCF/ASMX → APIs/messaging, legacy database modernization, monolith
decomposition, strangler migrations, and brownfield modernization generally. The core is
technology-neutral; technology intelligence ships in **Technology Packs** (§28), with `.NET
Framework → modern .NET` as the first, deeply implemented reference pack.

## 2. Design Principles

1. **Behavioral equivalence over coverage.** The test suite is the executable specification of
   the legacy system; the legacy system is the oracle until retirement.
2. **Capability-level strangler.** Business capabilities — not projects, layers, or files —
   are the migration unit.
3. **Foundation first.** Shared/infrastructure/enterprise concerns (logging, telemetry,
   configuration, auth foundations, error handling, adapters, CI/CD, test harness) migrate in
   foundation waves before any business capability.
4. **One axis of change at a time.** Each migration dimension stays independently observable.
5. **Facts → tools; meaning → agents; correctness → validators.**
6. **Evidence or it doesn't ship.** Every recommendation traces to repository evidence.
7. **Humans own irreversible decisions.** Frontend, scheduler tech, database targets, and
   business-semantics changes are Decision Register entries, never agent choices.
8. **Token/context frugality is binding.** References instead of content, manifests instead of
   dumps, deterministic tools instead of LLM enumeration, lazy loading everywhere.
9. **Agents are never the system of record.** Artifacts are persistent; agents are ephemeral;
   the orchestrator is stateful; the repository is authoritative for source.

## 3. BMad Integration Model

BMF is a **community module** complementing the official BMM (BMad Method) module — it never
duplicates or forks BMad core. BMM owns the general development lifecycle; BMF owns legacy
archaeology, characterization, migration boundaries, dependency DAGs, atomic waves, milestone
sequencing, differential validation, cutover, and retirement. Installation follows BMad v6
conventions: `skills/module.yaml` + `module-help.csv`, skills as `SKILL.md` directories,
discovery via `.claude-plugin/marketplace.json`, install via
`npx bmad-method install --custom-source https://github.com/guerchele/bmad-bmf`.
Installed location: `{project-root}/_bmad/bmf/`.

## 4. Standalone Runtime Model

The methodology's contracts — artifact model, JSON schemas, output tree, and the deterministic
scheduler — are host-agnostic. BMad is the primary host; the same artifacts can be driven by
any agent runtime or a future standalone CLI (`bmad-migrate …`, out of scope for 0.1).

## 5. Module Structure

See [DESIGN-BRIEF.md §12](DESIGN-BRIEF.md). Fifteen skills under `skills/`; shared
single-source-of-truth references live in `bmf-orchestrator/references/` (shared protocols,
schemas, state machine) because the installer only copies skill directories. Cross-skill
references use the installed path `{project-root}/_bmad/bmf/bmf-orchestrator/references/…`.

## 6. Domain Model

Core entities: **Capability** (business or shared-enterprise), **Boundary/Migration Slice**,
**Backlog item** (Epic/Story/Task/Spike/Enabler), **Dependency edge** (typed), **Wave**,
**Milestone**, **Gate**, **Decision**, **Unknown/Assumption**, **Evidence**, **Artifact**.
All are schema-governed (§8) and identified by stable IDs (§7).

## 7. Artifact Model

See [bmf-orchestrator/references/shared/artifact-protocol.md](../skills/bmf-orchestrator/references/shared/artifact-protocol.md).
Stable IDs are canonical identity; file+line locations are metadata; canonical versions are
immutable; lifecycle `DRAFT → REVIEW → VALIDATED → APPROVED → SUPERSEDED`; full provenance
(producer, inputs, supersedes, hash).

## 8. Artifact Registry

`{bmf_output_folder}/registry/index.json` (entries per `artifact-ref.schema.json`), central
sequence allocator (`sequences.json`), lease-based lock files (`locks/`). The registry is the
only path to canonical artifacts; agents use it for allocation, resolution, and version checks.

## 9. Context Reference Protocol

Delegation passes **context manifests** (`required` / `optional` / `excluded` artifact refs +
purpose); receivers lazily resolve only needed slices; results return as references plus the
structured findings block (SUMMARY/FACTS/EVIDENCE/RISKS/RECOMMENDATIONS/OPEN QUESTIONS/
ARTIFACTS/GATE). No agent receives the whole repository or artifact store.
Details: [context-protocol.md](context-protocol.md).

## 10. Code Intelligence Layer

Deterministic digestion before LLM reasoning: filesystem/solution/project/package parsing,
AST-level structure, LSP semantics where available, markup pipeline (.aspx/.ascx/.master/
.config/.asmx), git history, SQL object discovery — all landing in the Evidence store with
provenance. v0.1 specifies the deterministic commands agents run; a full Roslyn/tree-sitter
indexer is roadmap (§34). Details: [architecture.md](architecture.md).

## 11. Concurrency Model

Fifteen binding rules ([artifact-protocol.md §6](../skills/bmf-orchestrator/references/shared/artifact-protocol.md)):
append-oriented bias, optimistic versioning for normal edits, exclusive leases for critical
transitions, deterministic lock ordering, centralized ID allocation, transactional
milestone/wave transitions, atomic writes, never hold a lock across an LLM call.
Details: [concurrency.md](concurrency.md).

## 12. Agent Hierarchy

`migration-orchestrator` delegates hierarchically (no arbitrary recursion) to:
Reconnaissance analysts (repository, dotnet, webforms, windows-service, database, integration,
test, deployment/config-security) · Architecture (migration, strangler, data, integration,
testing) · Planning (capability, epic, story, task, dependency) · Scheduling (wave planner,
schedule optimizer via the deterministic tool, critical-path analyst) · Validation
(architecture, backlog, schedule validators) · Implementation (`migration-dev`).
In BMad these roles are expressed as delegation briefs inside the phase skills'
`references/` — see [agents.md](agents.md).

## 13. Skill Taxonomy

Fifteen installable skills: `bmf-setup`, `bmf-orchestrator`, `bmf-recon`, `bmf-characterize`,
`bmf-strategy`, `bmf-architect`, `bmf-plan`, `bmf-dependencies`, `bmf-schedule`,
`bmf-readiness`, `bmf-implement`, `bmf-validate`, `bmf-cutover`, `bmf-retire`,
`bmf-pack-dotnet`. Specialist analysis briefs, migration patterns, and pack recipes are
lazily-loaded `references/` inside their skills. Details: [skills.md](skills.md).

## 14. Workflow Definitions

Each phase skill embodies one workflow with an entry gate check, delegation map,
synthesis step, and exit gate. The phase → skill map and per-phase inputs/outputs are
specified in [workflows.md](workflows.md).

## 15. State Machine

```
DISCOVER → ANALYZE → CHARACTERIZE → STRATEGIZE → ARCHITECT → BOUNDARIES → PLAN
  → DEPENDENCIES → SCHEDULE → READINESS → [per wave: WAVE_READY → IMPLEMENT → VALIDATE
  → MILESTONE] → CUTOVER → RETIREMENT
```

Every transition is gate-controlled; any state can enter RECOVERY (retry / delegate / spike /
revise / escalate). State persists in `manifest.json`; every phase is resumable.
Details: [state-machine.md](state-machine.md).

## 16. Gate Model

Thirteen gates (RECON … RETIREMENT), each persisted per `gate.schema.json` with
`PASS | CONCERNS | FAIL`, findings, evidence, and approved artifacts. FAIL blocks; CONCERNS
requires recorded acknowledgment. Details: [gates.md](gates.md).

## 17. Dependency Model

Typed edges (HARD/SOFT/ORDERING/TECHNICAL/DATA/BUSINESS/ENVIRONMENT/RELEASE/MILESTONE/
DECISION; BLOCKS vs PREFERRED_ORDER). Forward-only invariant across the hierarchy;
container dependencies expand to leaf tasks; the task DAG is the authoritative execution
structure. Details: [backlog-model.md](backlog-model.md).

## 18. Backlog Model

Program → Wave → Epic → Story → Task, plus Spike/Enabler/ADR/Decision/Unknown. Wave 0 is
always Foundation. Per-capability lifecycle DISCOVER→…→RETIRE; migration-specific DoR/DoD;
retirement items for every legacy component. Details: [backlog-model.md](backlog-model.md).

## 19. Wave Model

Waves are sequential release units of complete (atomic) epics, closed by transactional
milestone barriers; epic- and task-level parallelism lives inside waves. Foundation waves
precede capability waves. Schema: `wave.schema.json`, `milestone.schema.json`.

## 20. Scheduling Model

LLM decomposes and estimates; `bmf-schedule.mjs` alone computes wave validation, dates,
slack, critical path (unlimited-capacity and resource-constrained modes), and diagnostics
(cycles, backward deps, epic splits, foundation-order violations, avoidable serialization).
Details: [scheduling.md](scheduling.md).

## 21. Gantt Model

Generated, never invented: executive Gantt (epic bars + milestone diamonds), engineering
Gantt (task bars, critical path marked), capability burn-up, strangler-ownership view — all
Mermaid (`.mmd`) plus `schedule.json` per `schedule.schema.json`.

## 22. Implementation Lifecycle

Wave activation → epic/story preparation → migration dev loop per task (characterize →
implement → differential test → review → validate parity) → epic validation → wave
integration → differential/data/deployment validation → milestone transaction.
Details: [implementation-lifecycle.md](implementation-lifecycle.md).

## 23. Validation Model

Deterministic validators wherever possible: schema conformance, DAG invariants, backlog
completeness ("would executing this backlog actually retire the legacy system?"), gate
criteria, schedule consistency, frugality rules. LLM validators only for semantic review.

## 24. Retirement Model

Every legacy component carries a retirement path: ownership switched → observation window →
disable → remove references → delete; the RETIREMENT gate verifies nothing meaningful remains
on the legacy path. Details: [implementation-lifecycle.md](implementation-lifecycle.md).

## 25. Recovery & Failure Handling

Any phase failure routes to RECOVERY: retry, delegate to a different specialist, spawn a
Spike for missing knowledge, revise artifacts (new versions), or escalate to the human.
Leases auto-release on agent failure; `manifest.json` checkpoints make every step resumable
without re-derivation.

## 26. Human Approval Model

Humans approve: Decision Register entries, CONCERNS gate acknowledgments, milestone
decisions (when `bmf_wave_milestones: mandatory`), cutover switches, and retirement
deletions. All approvals are recorded in the corresponding artifacts.

## 27. Security & Data Handling

Analysis phases are strictly read-only; secrets are always redacted (location + type, never
value); production fixtures are sanitized before becoming golden masters; no network access
beyond user authorization. See [guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md).

## 28. Extensibility (Technology Packs)

Packs contribute detection signatures, migration patterns, workload→mechanism mappings, and
test recipes without changing the core methodology. First pack: `bmf-pack-dotnet`
(.NET Framework, ASP.NET, WebForms, WCF, ASMX, Windows Services, ADO.NET/EF6, IIS,
SQL Server). Details: [technology-packs.md](technology-packs.md).

## 29. BMad Compatibility

Verified against current conventions: `module.yaml` config-prompt format, `module-help.csv`
menu registry, SKILL.md frontmatter + `references/` progressive disclosure, config loading
from `_bmad/config.yaml` (+ `config.user.yaml`, `bmf` section) with graceful fallback,
`.claude-plugin/marketplace.json` discovery.

## 30. Standalone Compatibility

Schemas, output tree, and the scheduler have no BMad dependency; skills reference installed
paths only for shared docs. A standalone runner can drive the same artifacts.

## 31. Community Distribution

Public GitHub repo → users install via `--custom-source` → propose to the BMad plugins
marketplace (`bmad-code-org/bmad-plugins-marketplace`) once mature. BMF-internal
infrastructure (registry, scheduler) stays inside the module; genuinely general pieces may be
proposed upstream separately.

## 32. Testing Strategy (of BMF itself)

Scheduler fixtures (`examples/fixtures/legacy-mini` valid + broken variants) exercise
validation and scheduling; install smoke test via `--custom-source`; consistency checks
(every referenced skill/schema/gate exists); frugality checks (no whole-repo reads, no
content-dump outputs).

## 33. Versioning

Semantic versioning of the module (`module_version` in `module.yaml`, mirrored in
`marketplace.json` and CHANGELOG). Artifact schemas carry `$id`s; breaking schema changes
bump the module minor pre-1.0, major post-1.0.

## 34. Roadmap

- 0.1: this specification, 15 skills, schemas, deterministic scheduler, .NET pack v1.
- 0.2: deterministic code-intelligence scripts (solution/csproj/markup parsers) shipped as
  skill tools; registry helper CLI (allocation, locking, atomic commit).
- 0.3: Roslyn/tree-sitter-based AST indexer + LSP client integration; standalone runner.
- 0.4+: additional Technology Packs (Java/Spring, PHP, Python 2→3, database-only,
  infrastructure); marketplace submission; upstream proposals for artifact referencing and
  context manifests if generally useful.
