# BMF Workflow Definitions

Each BMF phase skill is one workflow: check an entry gate, delegate to specialist agents (or a
deterministic tool), synthesize returns into canonical artifacts, evaluate an exit gate. This
document is the phase-by-phase contract; it does not restate lifecycle states/RECOVERY
([state-machine.md](state-machine.md)), gate artifact shape ([gates.md](gates.md),
[`gate.schema.json`](../skills/bmf-orchestrator/references/schemas/gate.schema.json)), the
delegation return contract/context manifests/concurrency rules
([artifact-protocol.md](../skills/bmf-orchestrator/references/shared/artifact-protocol.md),
[context-protocol.md](context-protocol.md)), or read-only/secrets/human-decision rules
([guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md)). All paths below
are relative to `{bmf_output_folder}` (default `.migration/`) per
[output-tree.md](../skills/bmf-orchestrator/references/shared/output-tree.md).

## 1. Phase → skill → gate map

Thirteen gate-bearing phases (`gate.schema.json` enum). DISCOVER and ANALYZE — separate
lifecycle states — share one RECON gate; CUTOVER — also a separate state — has no gate of its own
(§6). BOUNDARY reuses the STRATEGY skill but is not adjacent to it: ARCHITECT sits between them
because boundary placement needs the target architecture decided first.

| # | Phase (gate id) | State(s) | Owning skill |
| - | - | - | - |
| 1 | RECON | DISCOVER → ANALYZE | `bmf-recon` |
| 2 | CHARACTERIZATION | CHARACTERIZE | `bmf-characterize` |
| 3 | STRATEGY | STRATEGIZE | `bmf-strategy` |
| 4 | ARCHITECTURE | ARCHITECT | `bmf-architect` |
| 5 | BOUNDARY | BOUNDARIES | `bmf-strategy` (2nd run) |
| 6 | BACKLOG | PLAN | `bmf-plan` |
| 7 | DEPENDENCY | DEPENDENCIES | `bmf-dependencies` |
| 8 | SCHEDULE | SCHEDULE | `bmf-schedule` |
| 9 | READINESS | READINESS | `bmf-readiness` |
| 10 | IMPLEMENTATION | WAVE_READY → IMPLEMENT (per wave) | `bmf-implement` |
| 11 | VALIDATION | VALIDATE (per wave) | `bmf-validate` + `bmf-cutover` |
| 12 | MILESTONE | MILESTONE (per wave) | `bmf-validate` / orchestrator (transactional) |
| 13 | RETIREMENT | RETIREMENT | `bmf-retire` |

## 2. Delegation classification

Branches below are tagged `PARALLEL_SAFE | SEQUENTIAL | CONDITIONAL`
([guardrails.md §5](../skills/bmf-orchestrator/references/shared/guardrails.md#5-delegation-discipline)):
**PARALLEL_SAFE** writes disjoint artifacts (no shared target, no lock contention);
**SEQUENTIAL** consumes another branch's output, or is the synthesis/conflict step no parallel
branch can do alone; **CONDITIONAL** is gated by a detection signature (pack signature, e.g.
WebForms markup) or a prior finding (e.g. capability flagged critical) — decided at
manifest-construction time.

## 3. Phase workflows

### 1. RECON — `bmf-recon`
- **Entry:** `manifest.json` initialized, repo path confirmed, working tree clean.
- **Delegation:** deterministic inventory (solution/csproj/packages.config parsing) runs first —
  SEQUENTIAL, produces `ART-SYSTEM-001`. Eight analyst briefs then resolve against it: repository,
  dotnet, database, integration, test, deployment/config-security — PARALLEL_SAFE (disjoint
  subsystems). webforms, windows-service — CONDITIONAL, spawned only if inventory detection finds
  `.aspx/.ascx/.master` or `ServiceBase`/`TopShelf`.
- **Synthesis:** aggregate `EVID-*` into one current-state model; contested findings become
  `UNKNOWN-*`, never resolved guesses.
- **Artifacts:** `01-current-state/system-overview.md`, `architecture.md`, inventory JSONs;
  `artifacts/recon/*`; `.model/system.json`.
- **Exit:** every FACT cites evidence; no frugality violation (context-protocol.md §6 R2/R3);
  HIGH Unknowns have a proposed Spike.

### 2. CHARACTERIZATION — `bmf-characterize`
- **Entry:** RECON gate PASS/CONCERNS; `system-overview.md` approved.
- **Delegation:** one task per behavior-critical workload — PARALLEL_SAFE (disjoint fixtures);
  CONDITIONAL — only workloads RECON marked ambiguous/critical are characterized, not all;
  SEQUENTIAL for cross-cutting behavior (e.g. shared error handling), characterized once and
  referenced rather than re-derived per workload.
- **Synthesis:** classify each behavior intentional / accidental-but-depended-upon / definite-bug
  (DESIGN-BRIEF §2.6); capture golden masters
  (`fixtures/<capability>/{input.json,database.sql,expected.json}`, versioned in git, outside
  `.migration/`).
- **Artifacts:** behavior classification under `artifacts/recon/`; in-repo fixture files; new
  `UNKNOWN-*`/assumption entries.
- **Exit:** every business-critical workload has a fixture or a documented reason it can't; no
  "definite bug" reclassified intentional without written rationale.

### 3. STRATEGY — `bmf-strategy`
- **Entry:** CHARACTERIZATION gate PASS/CONCERNS.
- **Delegation:** capability-identification per candidate grouping — PARALLEL_SAFE; merge into
  one non-overlapping capability map — SEQUENTIAL (boundaries cross subsystem lines). Strangler-
  mode assignment (routing/scheduling-ownership/capability) — SEQUENTIAL, needs the final map.
- **Synthesis:** one capability map, no orphaned legacy component.
- **Artifacts:** `02-capabilities/capability-map.md`, `capabilities.json`, `context-map.md`.
- **Exit:** every capability evidence-linked; every capability has a strangler mode; no legacy
  entry point unassigned.

### 4. ARCHITECTURE — `bmf-architect`
- **Entry:** STRATEGY gate PASS/CONCERNS; capability map approved.
- **Delegation:** migration, strangler, data, integration, testing architecture agents
  ([agents.md](agents.md)) — PARALLEL_SAFE, distinct concerns each. Workload→mechanism options
  (Worker Service, Quartz.NET, Hangfire, MassTransit+RabbitMQ, Temporal, K8s CronJob, Azure-native)
  — CONDITIONAL on workload classification (DESIGN-BRIEF §11). Reconciling the five into one
  target + transitional architecture — SEQUENTIAL, after all return.
- **Synthesis:** architecture-validator checks no prescribed frontend/DB/scheduler as *the*
  answer (guardrails §3).
- **Artifacts:** `03-target/principles.md`, `options.md`, `architecture.md`,
  `decisions/DEC-xxx.md` (`HUMAN_DECISION_REQUIRED`).
- **Exit:** every irreversible tech choice has a Decision Register entry; architecture is
  evidence-backed and non-conflicting.

### 5. BOUNDARY — `bmf-strategy` (2nd invocation)
- **Entry:** ARCHITECTURE gate PASS/CONCERNS — boundary placement needs the chosen strangler
  routing/hosting mechanism.
- **Delegation:** one boundary-definition agent per capability — PARALLEL_SAFE where entry points
  and DB tables don't overlap. SEQUENTIAL conflict resolution runs (always, when detected — not
  conditional) whenever two agents claim the same legacy surface; reconciled together, never
  independently.
- **Synthesis:** one boundary set, no double-claimed legacy surface; rollback strategy drafted per
  boundary.
- **Artifacts:** `04-migration/boundaries.json`, `dependency-graph.json` (seed only), `risks.md`,
  `rollback-strategy.md`, `assumptions.md`.
- **Exit:** every capability maps to exactly one boundary; each confirms its strangler mode
  against the target architecture; each has a rollback strategy stub.

### 6. BACKLOG — `bmf-plan`
- **Entry:** BOUNDARY gate PASS/CONCERNS.
- **Delegation:** capability, epic, story, task planning agents. Epic decomposition per boundary
  — PARALLEL_SAFE. Story/task decomposition inside one epic — SEQUENTIAL to that epic's draft,
  PARALLEL_SAFE across sibling epics. Wave 0 enabler epics draft SEQUENTIAL-first so capability
  epics can depend on them; an epic gets an Enabler dependency only CONDITIONAL on a missing
  shared concern flagged upstream (e.g. no idempotency guard).
- **Synthesis:** backlog-validator runs the DESIGN-BRIEF §11 completeness check — "if executed
  exactly as written, would the legacy system actually be retired?"
- **Artifacts:** `07-backlog/program.md`, `epics/EPIC-xxx.md`, `stories/STORY-xxx.yyy.md` (tasks
  as in-file checklists), `.model/backlog.json` (task-granularity mirror).
- **Exit:** every legacy component has a Retirement Plan item; every story meets Definition of
  Ready; Wave 0 contains only Enablers; backlog-validator PASS.

### 7. DEPENDENCY — `bmf-dependencies`
- **Entry:** BACKLOG gate PASS/CONCERNS.
- **Delegation:** per-epic typed-edge extraction (HARD/SOFT/ORDERING/TECHNICAL/DATA/BUSINESS/
  ENVIRONMENT/RELEASE/MILESTONE/DECISION) — PARALLEL_SAFE, each reads only its own epic. DAG
  assembly + forward-only invariant check — SEQUENTIAL, centralized (global acyclicity can't be
  verified per-epic). Cross-epic edge reconciliation — CONDITIONAL, only when two extractions
  reference each other.
- **Synthesis:** one dependency graph; `dependency_rank` computed after the DAG is built, never
  used as the dependency mechanism (DESIGN-BRIEF §7).
- **Artifacts:** `04-migration/dependency-graph.json`, `.model/dependencies.json`.
- **Exit:** no cycles, no backward dependencies, no missing edges the backlog implies, no epic
  split across a boundary it doesn't own.

### 8. SCHEDULE — `bmf-schedule`
- **Entry:** DEPENDENCY gate PASS/CONCERNS.
- **Delegation:** no LLM content resolution — `bmf-schedule.mjs` alone computes wave assignment,
  dates, slack, critical path from `.model/backlog.json` + `.model/dependencies.json`
  (context-protocol.md §4: 0 resolved lines). Each capacity scenario (conservative/balanced/
  accelerated) is an independent deterministic run — PARALLEL_SAFE. A critical-path/schedule-
  optimizer agent explains the output — SEQUENTIAL, after the tool returns.
- **Synthesis:** schedule validator checks wave atomicity (no epic split) and foundation-first
  ordering.
- **Artifacts:** `08-planning/team-capacity.yaml`, `constraints.yaml`, `scenarios/*.yaml`,
  `waves/wave-NN.md`, `schedule.json`, `gantt/executive.mmd`, `gantt/engineering.mmd`,
  `gantt/burnup.md`.
- **Exit:** validator reports no cycles/backward deps/split epics/foundation-order
  violations/avoidable serialization/idle-resource-while-ready-work-exists.

### 9. READINESS — `bmf-readiness`
- **Entry:** SCHEDULE gate PASS/CONCERNS.
- **Delegation:** readiness checks per dimension (environment, test harness, CI/CD, duplicate-
  execution protection per guardrails §7, team capacity) — PARALLEL_SAFE; CONDITIONAL — a
  dimension is checked only if its enabler epic is scheduled in the wave about to activate.
- **Synthesis:** readiness report gates the first `WAVE_READY` transition.
- **Artifacts:** `gates/READINESS-*.md`; `waves/wave-00.md` annotated with confirmed readiness.
- **Exit:** Wave 0 prerequisites satisfied or scheduled first; no open blocking Unknown against
  Wave 1; idempotency/job-claim mechanism verified before any service-strangling task is
  scheduled.

### 10. IMPLEMENTATION (per wave) — `bmf-implement`
- **Entry:** `WAVE_READY` — READINESS gate PASS (Wave 0) or previous wave's MILESTONE
  `state == CLOSED` (Wave N>0, concurrency rule 11).
- **Delegation:** one `migration-dev` task per DAG-ready task — PARALLEL_SAFE across tasks with no
  edge between them, subject to typed resource capacity (e.g. backend=4); SEQUENTIAL within one
  task's own loop (§4); CONDITIONAL — differential testing runs only if a golden-master fixture
  exists for that behavior, else contract/integration tests substitute and the gap is logged.
- **Synthesis:** per-epic rollup once every story's tasks reach Definition of Done.
- **Artifacts:** `artifacts/implementation/*` (completion evidence, test-result refs); source
  diffs land in the target repo, never under `.migration/`.
- **Exit:** every epic in the wave is DoD-complete; all required test levels for its capabilities
  pass; no unresolved HIGH Unknown blocks the wave.

### 11. VALIDATION (per wave) — `bmf-validate` + `bmf-cutover`
- **Entry:** IMPLEMENTATION gate PASS/CONCERNS for every epic in the wave.
- **Delegation:** differential, data-reconciliation, deployment/observability, security/
  performance validation — PARALLEL_SAFE across capabilities (business-level observations only,
  DESIGN-BRIEF §3). Shadow-mode observation (`bmf-cutover`) — CONDITIONAL on risk-scoring marking
  the capability critical, and SEQUENTIAL: shadow observation must complete and compare clean
  before that capability's switch step runs.
- **Synthesis:** wave integration validation report; per-capability cutover state (shadow →
  switch → observe) recorded as evidence for MILESTONE.
- **Artifacts:** validation evidence under `artifacts/implementation/`; cutover records feed
  `gates/VALIDATION-W<N>.md`.
- **Exit:** the validation subset of milestone `required_checks` (`automated-tests-passing`,
  `characterization-differential-passing`, `integration-tests-passing`,
  `data-reconciliation-complete`, `observability-validated`, `performance-validated`,
  `security-validated`) all pass or are CONCERNS-acknowledged.

### 12. MILESTONE (per wave) — `bmf-validate` / orchestrator
- **Entry:** VALIDATION gate PASS/CONCERNS for the wave.
- **Delegation:** none — a decision step. Remaining `required_checks`
  (`all-epic-tasks-complete`, `rollback-procedure-validated`, `production-deployment-complete`,
  `post-deployment-verification-complete`, `legacy-functionality-retired-or-disabled`,
  `no-blocking-defects`) are evaluated against evidence phases 10-11 already produced.
- **Synthesis:** transactional `OPEN → VALIDATING → PASS|FAIL → CLOSED` (concurrency rule 11)
  under an exclusive lock (rule 6); human approval required when `bmf_wave_milestones: mandatory`
  (MODULE-SPECIFICATION.md §26).
- **Artifacts:** `gates/MILESTONE-W<N>.md` per
  [`milestone.schema.json`](../skills/bmf-orchestrator/references/schemas/milestone.schema.json).
- **Exit:** `state == CLOSED` — only then may the next wave's `WAVE_READY` precondition evaluate
  true; no wave starts on `PASS`-but-not-`CLOSED`.

### 13. RETIREMENT — `bmf-retire`
- **Entry:** the program's final wave MILESTONE is `CLOSED` (an individual component may retire
  earlier, right after its own wave's milestone closes and observation window passes — this gate
  is the whole-program sign-off).
- **Delegation:** one retirement-verification task per legacy component with a Retirement Plan
  item — PARALLEL_SAFE, no shared references; CONDITIONAL — delete step executes only once that
  component's disable-and-observe window (recorded at its wave's MILESTONE) has passed.
- **Synthesis:** final report answering the RETIREMENT gate's question directly — does anything
  meaningful remain on the legacy path?
- **Artifacts:** `reports/executive-summary.md`, `reports/migration-plan.md` (closing update),
  retirement checklist evidence under `artifacts/`.
- **Exit:** every Retirement Plan item is DONE (switch → observe → disable → remove references →
  delete); the legacy system is no longer required to build or run for any retired capability.

## 4. Per-wave implementation loop

Task-level loop inside phase 10, run once per DAG-ready task by its `migration-dev` agent — each
step SEQUENTIAL within the task; parallelism across independent ready tasks is phase 10's
PARALLEL_SAFE branch:

```
characterize → implement → differential test → review → validate parity
     │              │              │                │            │
     │              │              │                │            └ business-level observation,
     │              │              │                │              legacy vs modern (DESIGN-BRIEF §3)
     │              │              │                └ review against target pattern reference
     │              │              │                  (bmf-implement/references/patterns)
     │              │              └ golden-master fixture if one exists (CONDITIONAL, §3.2)
     │              └ writes to the target repo only, within this task's story/epic scope
     └ re-confirms the behavior this task touches against characterization evidence first
```

## 5. Milestone workflow

```
OPEN ──(all wave epics DoD-complete)──▶ VALIDATING ──(required_checks evaluated)──▶ PASS|FAIL
                                                                                        │
                                                                    (PASS + human approval
                                                                     where mandatory)
                                                                                        ▼
                                                                                     CLOSED
```

- `VALIDATING` is where phase 11's parallel validation activities run; the transition out of it
  into `PASS|FAIL` is the single sequential, lock-held decision (rule 6, never held across an LLM
  call — rule 8).
- `FAIL` routes to RECOVERY (state-machine.md); the wave does not advance and failing checks are
  re-attempted or escalated, never silently waived.
- Only `CLOSED` — not `PASS` — satisfies the next wave's `WAVE_READY` precondition; `PASS` alone
  lacks the recorded human approval `bmf_wave_milestones: mandatory` requires.

## 6. Where CUTOVER threads through

`CUTOVER` is a lifecycle state (state-machine.md) but not a gate — its work is verified through
the gates it feeds: `bmf-cutover`'s shadow-mode comparison and switch/observe records are
consumed as VALIDATION evidence (§3.11) and as MILESTONE `required_checks`
(`production-deployment-complete`, `post-deployment-verification-complete`,
`legacy-functionality-retired-or-disabled`, §3.12). There is no separate CUTOVER exit gate — a
wave cannot reach `CLOSED` without cutover evidence already satisfying those checks.
