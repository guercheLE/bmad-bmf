# BMF Design Brief (authoritative)

This is the single authoritative content brief for **BMF — Brownfield Modernization Framework**
(`guerchele/bmad-bmf`), a BMad-Method-compatible community module. Every document, schema, and
skill in this repository must agree with this brief. Where a doc and this brief conflict, this
brief wins and the doc is wrong.

## 1. Identity

- **Code**: `bmf` (verified: no collision with official registry codes bmb, cis, tea, bmad-loop, gds, automator, wds; `bmm` is the official BMad Method core module).
- **Name**: Brownfield Modernization Framework.
- **Purpose**: analyze, plan, schedule, implement, validate, and retire large brownfield
  modernization/migration programs where the existing system is the source of truth and
  **behavioral preservation is a primary constraint**.
- **Relationship to BMad**: complements the official BMM module — never duplicates or forks it.
  BMM owns the general development lifecycle; BMF owns legacy archaeology, characterization,
  migration boundaries, dependency DAGs, atomic waves, milestone sequencing, differential
  validation, cutover, and legacy retirement.
- **Scope**: technology-neutral core + **Technology Packs**. First pack: `.NET Framework →
  modern .NET` (WebForms, ASP.NET, Windows Services, WCF/ASMX, ADO.NET/EF6, IIS, SQL Server).
  The pack is the reference specialization, not the module boundary. Future packs: Java, PHP,
  Python 2→3, database-only, infrastructure.
- **Modes**: BMad module (primary) and standalone-ready contracts (artifact model, schemas,
  scheduler are host-agnostic).
- **Distribution**: `npx bmad-method install --custom-source https://github.com/guerchele/bmad-bmf`;
  discovery mode via `.claude-plugin/marketplace.json`; later, BMad plugins marketplace.

## 2. Methodology (non-negotiable)

1. **Capability-level strangler migration.** The migration unit is a business capability
   (Vertical Slice), never a project, layer, or file. Three strangler modes: routing (web),
   scheduling/job-ownership (services), capability (primary, umbrella of the other two).
2. **Foundation first.** Shared/infrastructure/enterprise concerns — logging, telemetry/
   observability, configuration, authentication/authorization foundations, error handling,
   messaging/data-access adapters, CI/CD, test harness, strangler routing, idempotency,
   correlation IDs — migrate in Wave 0 (Foundation wave(s)) **before any business capability**.
   The wave planner enforces this: no business-capability epic schedules before its required
   shared/enterprise enablers complete.
3. **Behavioral equivalence is the success metric** — not test-coverage percentage. The legacy
   system is retained as an executable behavioral oracle until each capability retires.
4. **One axis of change at a time.** Runtime migration → prove behavior → stabilize →
   architectural modernization → infrastructure modernization. Never simultaneously change
   runtime + ORM + database + UI + hosting.
5. **Hosts trigger use cases; they never contain them.** HTTP, queue, and scheduler entry points
   are thin adapters over application features.
6. **Don't blindly preserve bugs.** Every characterized behavior is classified: intentional
   (preserve), accidental-but-depended-upon (preserve now, fix later), definite bug with no
   dependency (fix deliberately, documented as an intentional behavior change).

## 3. Testing strategy

Levels, in order of introduction: **characterization** (freeze observed behavior) →
**integration** with real infrastructure via Testcontainers (SQL Server, RabbitMQ, Redis,
Azurite, WireMock, SMTP — never EF InMemory/SQLite substitutes for behavior-critical DB work) →
**contract** (both implementations satisfy the same request/response/side-effect contract) →
**differential** (legacy vs modern: same input + same seeded state → same business-level
observation) → **E2E** (few, expensive). Compare **business-level observations**, never raw DB
rows (audit columns, GUIDs, timestamps may legitimately differ). Golden-master fixtures are
versioned in git (`fixtures/<capability>/{input.json,database.sql,expected.json}`). Critical
capabilities run **shadow mode** (modern observes production input, produces no side effects,
results compared) before cutover. Duplicate-execution protection (idempotency, job claims,
distributed locks) is a prerequisite for service strangling.

## 4. Lifecycle state machine

```
DISCOVER → ANALYZE → CHARACTERIZE → STRATEGIZE → ARCHITECT → BOUNDARIES → PLAN
  → DEPENDENCIES → SCHEDULE → READINESS → [per wave: WAVE_READY → IMPLEMENT → VALIDATE
  → MILESTONE] → CUTOVER → RETIREMENT
```

Every transition passes a **gate**. Any state may enter **RECOVERY** (retry / delegate /
create spike / revise artifact / escalate to human). The orchestrator is stateful and reacts to
findings (e.g., unknown critical behavior → create Spike → analyze → update model → continue).

## 5. Gates

RECON, CHARACTERIZATION, STRATEGY, ARCHITECTURE, BOUNDARY, BACKLOG, DEPENDENCY, SCHEDULE,
READINESS, IMPLEMENTATION, VALIDATION, MILESTONE, RETIREMENT.
Each gate produces a persisted artifact: `status: PASS | CONCERNS | FAIL`, findings,
blocking_findings, warnings, evidence refs, approved_artifacts. A FAIL blocks the transition.
MILESTONE is the wave barrier: validation activities may run in parallel; the milestone
*decision* is sequential and transactional (`OPEN → VALIDATING → PASS|FAIL → CLOSED`; only
CLOSED activates the next wave).

## 6. Backlog model

Hierarchy: **Program → Wave → Epic → Story → Task**. First-class item types: Epic, Story, Task,
**Spike** (uncertainty → investigation, never fake certainty), **Enabler** (infrastructure that
delivers no business capability directly), **ADR**, **Decision** (Decision Register — human
decisions the AI must not make: frontend framework, scheduler tech, async-allowed, etc.),
**Unknown**/**Assumption** (registers; a high-impact Unknown blocks dependents until its Spike
resolves).

- Wave 0 is always a Foundation wave of shared/enterprise Enablers.
- Epics represent business capabilities or genuine foundations — never "convert all .csproj".
- Per-capability migration lifecycle: DISCOVER → CHARACTERIZE → ISOLATE → IMPLEMENT → VERIFY →
  SHADOW → SWITCH → OBSERVE → RETIRE (planner evaluates all stages; not all capabilities need all).
- Migration **Definition of Ready** (capability, entry points, dependencies, DB deps,
  integrations, characterization strategy, boundary, rollback, acceptance criteria, unresolved
  decisions identified) and **Definition of Done** (implementation, unit/integration/
  Testcontainers/differential tests pass, observability, production validation, ownership
  switched, rollback verified, legacy path disabled/retired).
- Every legacy component gets a **Retirement Plan** item (switch → observe → disable → remove
  references → delete).
- Migration Slice artifact per capability (YAML: legacy entry points/services/db/integrations,
  target architecture/host/feature, strategy, testing requirements, risk, dependencies).

## 7. Scheduling model (deterministic; LLM never invents dates)

Division of labor: **LLM produces** work decomposition, dependencies, three-point estimates,
resource needs, constraints. **The deterministic scheduler** (`bmf-schedule.mjs`) produces wave
assignment, start/finish, slack, critical path, Gantt, burn-up.

Invariants:
- Waves are strictly **sequential**, separated by mandatory milestone barriers:
  `finish(Wave N milestone) ≤ start(Wave N+1)`.
- An Epic is **atomic** to exactly one wave; a wave contains only complete epics.
- Forward-only dependencies: for A→B, `wave(A) ≤ wave(B)`; if equal, `epic(A) ≤ epic(B)`;
  higher-numbered items never block lower-numbered ones. Backward dependencies are rejected,
  not repaired silently.
- `sequence` (human-readable ordering) is separate from `depends_on` (machine semantics);
  IDs are stable (`EPIC-003`, `TASK-003.002.004`); `dependency_rank` is computed **after** the
  DAG is built, never used as the dependency mechanism.
- The **task DAG is the authoritative execution structure**. Maximize parallelism among
  independent siblings (epics within a wave, tasks within an epic) subject to resource
  constraints (typed capacity, e.g. backend=4, qa=2).
- Two scheduling modes: unlimited-capacity (theoretical dependency critical path) and
  resource-constrained (realistic schedule).
- Dependency types: HARD, SOFT, ORDERING, TECHNICAL, DATA, BUSINESS, ENVIRONMENT, RELEASE,
  MILESTONE, DECISION (an undecided Decision Register entry blocks its dependents). Only
  hard-blocking types constrain the schedule; PREFERRED_ORDER does not.
- Validator detects: cycles, backward deps, missing deps, epic split across waves, resource
  over-allocation, false epic/story barriers, avoidable serialization (independent work
  serialized), idle-resource-while-ready-work-exists, critical-path inconsistencies.
- Outputs: `schedule.json`, executive + engineering **Mermaid Gantt** (`.mmd`), critical path,
  capability burn-up, strangler legacy-ownership chart, scenario support
  (conservative/balanced/accelerated from capacity configs).

## 8. Artifact model & context protocol (token frugality is a first-class requirement)

BMad is known for heavy token/context consumption; **BMF must be frugal everywhere**:

- **Stable artifact IDs are canonical identity** (`ART-<FAMILY>-<seq>`); file + start/end line
  are generated location metadata, never identity. Multiple artifacts per file are allowed.
- Registry entry: id, type, version, status, location {file, start_line, end_line}, producer
  {agent, workflow}, inputs (artifact refs), supersedes, sha256, created_at.
- Artifact lifecycle: DRAFT → REVIEW → VALIDATED → APPROVED → SUPERSEDED. Committed canonical
  versions are **immutable**; changes create new versions.
- **Agents return references, not content**: `ART-RECON-003 @ .migration/artifacts/recon.md#L144-L231`.
  Structured findings only: SUMMARY / FACTS / EVIDENCE / RISKS / RECOMMENDATIONS /
  OPEN QUESTIONS / ARTIFACTS. Never reasoning transcripts, never inlined file dumps.
- **Context manifests** per delegated task: `required` / `optional` / `excluded` artifact refs +
  purpose. Content is resolved lazily, slice-by-slice, only when needed.
- **No agent ever receives the whole repository.** Inventory first (cheap, static), then
  specialists receive only relevant file lists/report refs.
- Skills are lean: short SKILL.md bodies; detail in `references/*.md` loaded only when the step
  requires it; shared conventions live once (orchestrator's `references/shared/`) and are
  referenced, never repeated.

## 9. Concurrency rules (15)

1. Agents must not directly concurrently edit canonical artifacts.
2. Prefer creating new artifacts over mutating existing ones (append-oriented bias).
3. Canonical artifacts are versioned and immutable once committed.
4. Artifact IDs are stable; file/line locations are references, not identity.
5. Concurrent edits use optimistic version checking (expected_version; CONFLICT → reload/rebase/retry).
6. Critical state transitions use exclusive locks (milestones, wave transitions, compaction).
7. Locks use leases and timeouts; agent failure auto-releases via lease expiry.
8. **Never hold a lock while invoking an LLM.**
9. Lock acquisition follows deterministic canonical resource-ID ordering (deadlock prevention).
10. Sequence/ID allocation is centralized (registry allocates; agents propose, planner assigns; immutable once committed).
11. Milestone and wave transitions are transactional state-machine operations.
12. Canonical artifact writes are atomic (temp file → fsync → rename → registry update).
13. Every artifact retains provenance and parent/input references.
14. Agents return references, not artifact contents, unless explicitly requested.
15. The orchestrator maintains only compact context manifests; content loads lazily.

Lock hierarchy: Program → Wave → Epic → Story → Task → Artifact → Section; acquire at the
lowest sufficient level; section-level locks so independent sections don't block each other.

## 10. Code Intelligence layer

`Facts → deterministic tools; Meaning → agents; Correctness → validators.`
Deterministic (scripts/parsers, never LLM guessing): filesystem/solution/csproj/packages.config
parsing, target frameworks, project/assembly references, AST-level structure (classes, methods,
inheritance, call sites, WebForms controls/event handlers, SQL strings), LSP semantics where a
language server exists (references, symbols, types), markup pipeline (.aspx/.ascx/.master/
.config/.resx/.asmx), git history, SQL object discovery, test discovery. Everything lands in an
**Evidence store** with provenance (file, lines, observed flag, confidence). LLM reasoning:
capability identification, business behavior, migration boundaries, strategy, architecture,
decomposition, risk. Full Roslyn/tree-sitter indexer is a future milestone; skills specify the
deterministic commands agents run today.

## 11. Epistemics & guardrails

- Every finding labeled **FACT / INFERENCE / RECOMMENDATION** with **CONFIDENCE**.
- Every claim classified **Observed / Inferred / Proposed / Assumed / Validated** — never conflated.
- Every migration recommendation cites evidence artifacts (auditability).
- Analysis phases are strictly **read-only**: never modify source/config/DB, never install
  packages, never execute destructive commands; only the `.migration/` output tree is written.
- **Secrets are always redacted**: report location + type + "REDACTED", never the value
  (connection strings, passwords, API keys, certificates, JWT/OAuth secrets, PII in fixtures).
- **Never prescribe frontend technology** or a single scheduler/worker technology. Produce
  evaluated options + a Decision Register entry with owner/status. Same for database targets.
- Workload classification for services: SCHEDULED / EVENT-DRIVEN / QUEUE-DRIVEN / POLLING /
  LONG-RUNNING / WORKFLOW / STARTUP-SHUTDOWN / HOUSEKEEPING → candidate mechanisms (Worker
  Service, Quartz.NET, Hangfire, MassTransit+RabbitMQ, Temporal, K8s CronJob, Azure-native)
  with reasons and constraints — options, never a forced answer.
- Risk scoring is algorithmic where possible (criticality × dependencies × integrations ×
  DB coupling × test gap × concurrency complexity × legacy coupling); the LLM explains scores,
  never invents "this feels high risk".
- Unknowns become Spikes; Spikes block dependents in the DAG.
- Delegation is hierarchical and only to explicitly authorized subagents; no recursive spawning.
- Final backlog validator answers: "If a team executed this backlog exactly as written, would
  the legacy system actually be retired?" — detecting orphan DB deps, jobless service workloads,
  integrations without contract tests, capabilities without characterization, stories without
  rollback, legacy components without retirement items, missing ADRs, assumed frontend.

## 12. Module structure (BMad v6 conventions — verified against bmad-builder)

The installer copies **subdirectories of `skills/` that contain `SKILL.md`**; everything a
skill needs at runtime must live inside a skill directory. Installed path:
`{bmf-skills-root}/<skill>/`, where **`{bmf-skills-root}`** is the directory holding all
`bmf-*` skills — `{project-root}/.claude/skills` in Claude Code installs (verified against
installer behavior), `{project-root}/_bmad/bmf` in module-directory hosts, `skills/` in this
repository. Every SKILL.md resolves this token in its On Activation section; cross-skill
references are always written with it, never with host-specific absolute paths.

```
bmad-bmf/
├── README.md · CHANGELOG.md · LICENSE
├── .claude-plugin/marketplace.json         # discovery mode
├── docs/                                   # spec (not installed)
├── examples/fixtures/legacy-mini/          # scheduler fixtures (not installed)
└── skills/
    ├── module.yaml                         # code: bmf + config prompts
    ├── module-help.csv                     # menu registry (BMad help format)
    ├── bmf-setup/                          # module setup skill (BMad convention)
    ├── bmf-orchestrator/                   # agent skill: state machine, gates, delegation
    │   └── references/
    │       ├── shared/                     # artifact-protocol.md, epistemics.md,
    │       │                               # guardrails.md, output-tree.md  (SSOT, referenced by all)
    │       ├── schemas/                    # 12 JSON Schemas
    │       ├── state-machine.md · gates.md · delegation.md
    ├── bmf-recon/                          # workflow: recon; references/analysts/*.md (8 briefs)
    ├── bmf-characterize/
    ├── bmf-strategy/                       # capability mapping + boundaries + strangler strategy
    ├── bmf-architect/                      # target options + ADR/Decision Register
    ├── bmf-plan/                           # epics → stories → tasks (+spikes/enablers, DoR/DoD)
    ├── bmf-dependencies/                   # DAG modeling + validation
    ├── bmf-schedule/                       # waves/gantt; tools/bmf-schedule.mjs lives here
    ├── bmf-readiness/
    ├── bmf-implement/                      # migration dev loop; references/patterns/*.md
    ├── bmf-validate/                       # wave validation + milestone
    ├── bmf-cutover/
    ├── bmf-retire/
    └── bmf-pack-dotnet/                    # .NET Technology Pack as a skill
```

Cross-skill references use the installed path
`{bmf-skills-root}/bmf-orchestrator/references/...`.

## 13. Output tree produced on a target project

Configured root (default `{project-root}/.migration/`):

```
.migration/
├── manifest.json                 # run state, resumability
├── registry/                     # artifact registry (index.json + locks/)
├── artifacts/                    # canonical artifact files (multiple artifacts per file)
├── 01-current-state/  02-capabilities/  03-target/   # options + selected-decisions
├── 04-migration/                 # boundaries, dependency-graph, risks, rollback
├── 07-backlog/                   # epics/ + stories/ — tasks are checklists inside story
│                                 # files (BMad convention); task granularity lives in
│                                 # .model/backlog.json for the scheduler
├── 08-planning/                  # scenarios/, waves/, gantt/ (*.mmd), schedule.json
├── decisions/  unknowns/  gates/
├── reports/                      # executive-summary.md, migration-plan.md, testing-strategy.md
└── .model/                       # machine-readable mirrors: system.json, capabilities.json,
                                  # dependencies.json, backlog.json, waves.json, schedule.json
```

## 14. Config (module.yaml prompts → `_bmad/config.yaml` values)

`bmf_output_folder` (default `{project-root}/.migration`), `bmf_target_framework` (default
`net10.0`), `bmf_frontend_strategy` (default `user-choice` — options only, humans decide),
`bmf_database_strategy` (default `preserve`), `bmf_wave_milestones` (default `mandatory`),
`bmf_max_parallel_epics` (default `4`), plus team capacity and risk tolerance captured during
scheduling, not hardcoded.

## 15. Writing conventions for this repository

- SKILL.md: YAML frontmatter (`name`, `description` with trigger phrases), `# Title`,
  `## Overview`, `## On Activation` (config load → intent detection → route to reference file),
  short body (~100–150 lines max), everything else in `references/`.
- All skills load `_bmad/config.yaml` (root + `bmf` section) with graceful fallback and
  sensible defaults, per bmad-builder convention.
- Docs are English, concise, mechanism-first; ASCII/Mermaid diagrams where they clarify.
- Every skill's Output section returns artifact references + gate result — never content dumps.
