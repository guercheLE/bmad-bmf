# BMF State Machine

Full detail behind `SKILL.md`'s loop. Loaded by the orchestrator on every start/resume step.
Cites `./shared/artifact-protocol.md`, `./shared/guardrails.md`, `./shared/output-tree.md`,
`./schemas/*.json` rather than restating them.

## 1. State list (program-level, in order)

```
DISCOVER → ANALYZE → CHARACTERIZE → STRATEGIZE → ARCHITECT → BOUNDARIES → PLAN
  → DEPENDENCIES → SCHEDULE → READINESS → [per wave: WAVE_READY → IMPLEMENT → VALIDATE
  → MILESTONE] → CUTOVER → RETIREMENT
```

DISCOVER/ANALYZE are two steps of one delegation (`bmf-recon`) sharing one exit gate. The
`[per wave: …]` bracket repeats once per row of `.model/waves.json`, strictly sequentially
(`finish(milestone W_n) ≤ start(W_n+1)` — scheduling model invariant, DESIGN-BRIEF §7). CUTOVER
and RETIREMENT are capability-scoped: the orchestrator may start a capability's CUTOVER as soon
as that capability's wave MILESTONE is `CLOSED`, without waiting for later waves.

All 13 gate types are defined in `./schemas/gate.schema.json`; every state below names the gate
type it produces (or "none" for states that only checkpoint). RECON covers DISCOVER+ANALYZE, so
the 15 states map onto exactly 13 gate evaluations plus 2 checkpoint-only states (DISCOVER,
WAVE_READY-if-reusing-READINESS is still a gate — see 2.11).

## 2. Per-state detail

Each entry: purpose · owning skill · entry gate · exit gate · artifacts in (read) · artifacts
out (write, per `./shared/output-tree.md`) · transition rule.

### 2.1 DISCOVER
- **Purpose**: cheap static inventory of the target path — solution/project files, frameworks,
  package manifests, entry points — before any expensive analysis (epistemics.md §6 division of
  labor: facts come from deterministic tools first).
- **Owning skill**: `bmf-recon` (first sub-step of its `analyze` action).
- **Entry gate**: none (program start) or prior program's RETIREMENT gate if re-targeting a
  follow-on program.
- **Exit gate**: none standalone — folds into RECON gate at end of ANALYZE.
- **In**: target `path` only (never the whole repo tree loaded into context — file lists only).
- **Out**: `01-current-state/inventory:*.json`, `.model/system.json` (partial).
- **Transition**: always proceeds to ANALYZE; inventory failure (unreadable path, empty
  solution) is a hard stop, not a gate FAIL — report to user, do not write a gate artifact.

### 2.2 ANALYZE
- **Purpose**: parallel specialist analysts (bmf-recon's 8 analyst briefs) turn inventory into
  evidence with provenance — architecture, entry points, data access, integrations, background
  workloads, tests, config/secrets, dependency graph.
- **Owning skill**: `bmf-recon`.
- **Entry gate**: none (continues from DISCOVER).
- **Exit gate**: **RECON**.
- **In**: `01-current-state/inventory:*.json`.
- **Out**: `artifacts/recon/*` (EVID-* evidence), `01-current-state/system-overview.md`,
  `01-current-state/architecture.md`, `.model/system.json` (complete).
- **Transition**: RECON PASS/CONCERNS → CHARACTERIZE. FAIL → RECOVERY (see §4); most common
  cause is an analyst returning INFERENCE/RECOMMENDATION without FACT+evidence — reject and
  re-delegate that analyst only (`retry`), never redo the whole phase.

### 2.3 CHARACTERIZE
- **Purpose**: plan characterization coverage (golden-master fixtures, Testcontainers targets,
  behavior classification: intentional / accidental-but-depended-upon / definite-bug).
- **Owning skill**: `bmf-characterize`.
- **Entry gate**: RECON (must be PASS or acknowledged CONCERNS).
- **Exit gate**: **CHARACTERIZATION**.
- **In**: `ART-SYSTEM-*`, `ART-EVID-*` (via context manifest, not full recon dump).
- **Out**: `artifacts/recon/characterization-plan.md` or equivalent under `artifacts/`,
  `.model/system.json` (behavior classifications appended).
- **Transition**: PASS/CONCERNS → STRATEGIZE. FAIL (e.g. a critical capability has no viable
  characterization strategy) → RECOVERY.

### 2.4 STRATEGIZE
- **Purpose**: map business capabilities and choose a strangler strategy per capability
  (routing / scheduling-ownership / capability-primary) — the migration unit is always a
  capability, never a file or layer (DESIGN-BRIEF §2.1).
- **Owning skill**: `bmf-strategy` (first invocation).
- **Entry gate**: CHARACTERIZATION.
- **Exit gate**: **STRATEGY**.
- **In**: `ART-SYSTEM-*`, characterization plan, `ART-EVID-*` relevant to capability seams.
- **Out**: `02-capabilities/capability-map.md`, `02-capabilities/capabilities.json`,
  `02-capabilities/context-map.md`, `.model/capabilities.json`.
- **Transition**: PASS/CONCERNS → ARCHITECT. FAIL (capabilities don't partition the system, or a
  capability has no assignable strangler mode) → RECOVERY.

### 2.5 ARCHITECT
- **Purpose**: produce target + transitional architecture options and ADRs. Never prescribes
  frontend, a single scheduler/worker technology, or a database engine change — those become
  Decision Register entries (`./shared/guardrails.md` §3).
- **Owning skill**: `bmf-architect`.
- **Entry gate**: STRATEGY.
- **Exit gate**: **ARCHITECTURE**.
- **In**: capability map, `ART-EVID-*` for workload classification (scheduled/event-driven/
  queue-driven/polling/long-running/workflow/startup-shutdown/housekeeping).
- **Out**: `03-target/principles.md`, `03-target/options.md`, `03-target/architecture.md`,
  `decisions/DEC-*.md` (frontend, scheduler, database — per `./schemas/decision.schema.json`,
  `status: HUMAN_DECISION_REQUIRED` or `ARCHITECTURAL_DECISION_REQUIRED`).
- **Transition**: PASS/CONCERNS → BOUNDARIES. FAIL (options lack evidence, or a decision was
  silently resolved instead of registered) → RECOVERY.

### 2.6 BOUNDARIES
- **Purpose**: define concrete migration boundaries per capability against the chosen target
  architecture options (seam location, strangler routing details, rollback boundary).
- **Owning skill**: `bmf-strategy` (second invocation — same skill, boundaries need target
  architecture context that didn't exist at STRATEGIZE time).
- **Entry gate**: ARCHITECTURE.
- **Exit gate**: **BOUNDARY**.
- **In**: capability map, target architecture options, unresolved `DEC-*` (boundaries may
  reference an undecided item but must not depend on its resolution to be well-formed).
- **Out**: `04-migration/boundaries.json` (per `./schemas/boundary.schema.json`),
  `03-target/selected-decisions.md` (mirror of any decisions resolved so far).
- **Transition**: PASS/CONCERNS → PLAN. FAIL (a boundary crosses a capability seam, or has no
  rollback path) → RECOVERY.

### 2.7 PLAN
- **Purpose**: decompose into epics → stories → tasks (+ Spikes, Enablers) with acceptance
  criteria and DoR/DoD (DESIGN-BRIEF §6). Wave 0 is always Foundation Enablers.
- **Owning skill**: `bmf-plan`.
- **Entry gate**: BOUNDARY.
- **Exit gate**: **BACKLOG**.
- **In**: boundaries, capability map, target architecture, open `DEC-*`/`UNKNOWN-*`.
- **Out**: `07-backlog/program.md`, `07-backlog/epics/EPIC-*.md`,
  `07-backlog/stories/STORY-*.md` (tasks as checklists inside story files — never separate task
  files), `.model/backlog.json` (task-granular mirror for the scheduler),
  `unknowns/UNKNOWN-*.md`.
- **Transition**: PASS/CONCERNS → DEPENDENCIES. FAIL (an epic is not a business capability or
  genuine foundation, a story lacks rollback, or Wave-0-eligible enablers are missing) →
  RECOVERY.

### 2.8 DEPENDENCIES
- **Purpose**: build and validate the typed dependency DAG (HARD/SOFT/ORDERING/TECHNICAL/DATA/
  BUSINESS/ENVIRONMENT/RELEASE/MILESTONE) across waves/epics/stories/tasks.
- **Owning skill**: `bmf-dependencies`.
- **Entry gate**: BACKLOG.
- **Exit gate**: **DEPENDENCY**.
- **In**: `.model/backlog.json`.
- **Out**: `04-migration/dependency-graph.json`, `.model/dependencies.json`.
- **Transition**: PASS/CONCERNS → SCHEDULE. FAIL (cycle, backward dependency, missing dependency
  target) → RECOVERY — backward/cyclic deps are **rejected, not silently repaired**
  (DESIGN-BRIEF §7).

### 2.9 SCHEDULE
- **Purpose**: deterministic wave assignment, critical path, Gantt, burn-up. LLM supplies
  decomposition/estimates upstream; `tools/bmf-schedule.mjs` (in `bmf-schedule` skill) computes
  dates — the orchestrator never lets an LLM invent a date (DESIGN-BRIEF §7).
- **Owning skill**: `bmf-schedule`.
- **Entry gate**: DEPENDENCY.
- **Exit gate**: **SCHEDULE**.
- **In**: `.model/dependencies.json`, `.model/backlog.json`, `08-planning/team-capacity.yaml`,
  `08-planning/constraints.yaml`.
- **Out**: `08-planning/schedule.json`, `08-planning/gantt/executive.mmd`,
  `08-planning/gantt/engineering.mmd`, `08-planning/gantt/burnup.md`,
  `08-planning/scenarios/*.yaml`, `.model/waves.json`, `.model/schedule.json`.
- **Transition**: PASS/CONCERNS → READINESS. FAIL (epic split across waves, resource
  over-allocation, avoidable serialization, idle-resource-while-ready-work-exists) → RECOVERY.

### 2.10 READINESS
- **Purpose**: program-level go/no-go — Wave 0 enablers exist and are scheduled first, decisions
  blocking the first wave are resolved or explicitly deferred with acknowledged risk, rollback
  and observability are specified.
- **Owning skill**: `bmf-readiness`.
- **Entry gate**: SCHEDULE.
- **Exit gate**: **READINESS** (program-scoped, id e.g. `PROGRAM-READINESS-01`).
- **In**: `.model/waves.json`, `.model/backlog.json`, open `decisions/DEC-*.md`.
- **Out**: `gates/READINESS-*.json`.
- **Transition**: PASS/CONCERNS → enter per-wave loop at `WAVE_READY` for wave 0. FAIL
  (foundation-first violated: a business epic scheduled before its required enabler) →
  RECOVERY.

### 2.11 WAVE_READY (per wave, repeats)
- **Purpose**: lightweight per-wave checkpoint — predecessor wave's MILESTONE is `CLOSED` (or
  this is wave 0), this wave's `entry_criteria` (from `08-planning/waves/wave-NN.md`) are met,
  resources are available for `bmf_max_parallel_epics`.
- **Owning skill**: `bmf-readiness` (reused in lightweight per-wave mode).
- **Entry gate**: predecessor wave's MILESTONE = `CLOSED`, or program READINESS PASS for wave 0.
- **Exit gate**: **READINESS**, reused per wave (id e.g. `WAVE-02-READINESS-01`) — same gate
  type as 2.10, scoped narrower.
- **In**: `08-planning/waves/wave-NN.md`, prior milestone record.
- **Out**: `gates/WAVE-NN-READINESS-*.json`.
- **Transition**: PASS/CONCERNS → IMPLEMENT for this wave. FAIL → RECOVERY (do not open the wave
  — this is the enforcement point for "wave ordering is a program control, not a suggestion",
  `./shared/guardrails.md` §8).

### 2.12 IMPLEMENT (per wave, repeats)
- **Purpose**: execute the wave — migration dev loop per task (characterize → implement →
  differential test → review → validate) inside each epic/story. This is the one state where
  source code changes; scope is strictly the active wave's stories/tasks
  (`./shared/guardrails.md` §1).
- **Owning skill**: `bmf-implement` (action `execute`, arg `{wave}`).
- **Entry gate**: WAVE_READY (this wave's READINESS PASS/CONCERNS).
- **Exit gate**: **IMPLEMENTATION**.
- **In**: `.model/backlog.json` (this wave's epics/stories/tasks), boundaries, architecture,
  characterization plan.
- **Out**: `artifacts/implementation/*`, updated task checklists inside
  `07-backlog/stories/STORY-*.md`, `.model/backlog.json` (status updates).
- **Transition**: PASS/CONCERNS → VALIDATE for this wave. FAIL (task done without passing
  differential tests, or duplicate-execution protection missing for a strangled service
  workload) → RECOVERY, typically `delegate` back to `bmf-implement` for the specific failing
  task, never a whole-wave redo.

### 2.13 VALIDATE (per wave, repeats)
- **Purpose**: validate the completed wave — differential (legacy vs modern, business-level
  observations only), integration (Testcontainers), data reconciliation, rollback rehearsal.
  Validation activities run in parallel; see MILESTONE below for the sequential decision.
- **Owning skill**: `bmf-validate` (action `validate`, arg `{wave}`).
- **Entry gate**: IMPLEMENTATION.
- **Exit gate**: **VALIDATION**.
- **In**: implementation artifacts, golden-master fixtures
  (`fixtures/<capability>/{input.json,database.sql,expected.json}`).
- **Out**: `artifacts/implementation/validation-*`, updated `check_results` feeding the
  milestone record.
- **Transition**: PASS/CONCERNS → MILESTONE (open the transaction). FAIL → RECOVERY; a FAIL here
  never auto-opens the milestone.

### 2.14 MILESTONE (per wave, repeats)
- **Purpose**: the wave barrier. Sequential, transactional decision over the `required_checks`
  in `./schemas/milestone.schema.json`: `OPEN → VALIDATING → PASS|FAIL → CLOSED`. Only `CLOSED`
  activates the next wave (`./shared/artifact-protocol.md` §6 rule 11).
- **Owning skill**: `bmf-validate` (owns both VALIDATE and MILESTONE for a wave — one skill
  invocation spans validation activity and the milestone decision it feeds).
- **Entry gate**: VALIDATION.
- **Exit gate**: **MILESTONE**.
- **In**: VALIDATION gate result, `check_results` array.
- **Out**: `.migration/` milestone record (recommend `04-migration/` or a wave-scoped file under
  `08-planning/waves/wave-NN.md`; the milestone object itself follows
  `./schemas/milestone.schema.json` and is registered as an artifact of type not in the
  registry's generic list — store under `gates/` alongside the MILESTONE gate result since the
  two are produced together).
- **Transition**: `PASS` + `CLOSED` → advance to `WAVE_READY` for wave N+1, or to CUTOVER if this
  was the last wave. `FAIL` → `CLOSED` still records the transaction end, but the *program*
  enters RECOVERY (the wave does not advance; remediation tasks are added back into this wave's
  backlog and IMPLEMENT re-runs for just those tasks). Never hold this transaction's lock while
  an LLM call is in flight (concurrency rule 8).

### 2.15 CUTOVER (per capability, may start once its wave is CLOSED)
- **Purpose**: shadow → switch → observe production ownership transfer for one capability.
  Ownership transfer is recorded and reversible during the observation window.
- **Owning skill**: `bmf-cutover` (action `cutover`, arg `{capability}`).
- **Entry gate**: owning wave's MILESTONE = `CLOSED`.
- **Exit gate**: none in the 13-gate enum — cutover produces **cutover records**, consumed as
  evidence by this capability's RETIREMENT gate.
- **In**: implementation + validation artifacts for the capability, rollback strategy.
- **Out**: `04-migration/rollback-strategy.md` (updated), cutover records under
  `artifacts/implementation/` or a dedicated `cutover/` area — reference-only, never duplicate
  production data into artifacts.
- **Transition**: successful observe window → RETIREMENT for this capability's legacy
  components. Any regression observed during shadow/observe → RECOVERY (`revise`: switch back,
  keep legacy as owner, re-open IMPLEMENT tasks for the gap).

### 2.16 RETIREMENT (per capability)
- **Purpose**: plan and execute retirement of legacy components once the capability is validated
  in production: switch → observe → disable → remove references → delete.
- **Owning skill**: `bmf-retire`.
- **Entry gate**: successful CUTOVER observation window for the capability.
- **Exit gate**: **RETIREMENT**.
- **In**: cutover records, retirement plan items created at PLAN time for this capability's
  legacy components.
- **Out**: `gates/RETIREMENT-*.json`, updated retirement plan status.
- **Transition**: PASS → capability is done; when every capability in every wave reaches
  RETIREMENT PASS, the program is complete (record in `manifest.json`, `status: complete`).
  FAIL (a legacy reference still exists, or the legacy path is not actually disabled) →
  RECOVERY.

## 3. Manifest.json update recipe

`manifest.json` lives at `{bmf_output_folder}/manifest.json`. No dedicated JSON Schema exists
for it yet (not in `./schemas/`); until one is added, write this shape and keep it stable:

```json
{
  "version": 1,
  "target_path": "<path given to start>",
  "bmf_output_folder": "<resolved absolute path>",
  "status": "active | recovery | complete",
  "current_phase": "<phase name, e.g. STRATEGIZE>",
  "current_state": "<state id from §1/§2, e.g. BOUNDARIES>",
  "active_wave": "<W-id or null>",
  "last_completed_step": "<state id + short step label>",
  "gate_history": [
    { "gate": "RECON", "id": "RECON-01", "status": "PASS", "evaluated_at": "<ISO-8601>" }
  ],
  "recovery": null,
  "updated_at": "<ISO-8601>"
}
```

Write recipe (concurrency rule 12 — atomic write):

1. Read current `manifest.json` (or initialize the object above on `start`).
2. Update fields for the transition about to happen (e.g. `status: "active"`,
   `current_state: "<state about to run>"`) **before** delegating to the phase skill — so a crash
   mid-delegation resumes at the right state, not the prior one.
3. Write to `manifest.json.tmp` in the same directory.
4. `fsync` the temp file.
5. Atomically rename `manifest.json.tmp` → `manifest.json`.
6. After the phase skill returns its structured findings + gate result, repeat steps 2–5:
   append to `gate_history`, set `last_completed_step`, advance `current_state` to the next
   state per §1, clear `recovery` if the gate PASSed.
7. On any RECOVERY action, set `status: "recovery"` and populate `recovery: {action, reason,
   state, opened_at}` in the same atomic write; clear it only when the recovered state next
   PASSes.

Never write `manifest.json` while a delegated skill's LLM call is in flight (rule 8) — the two
writes above bracket the delegation, they do not happen during it.

## 4. RECOVERY

Any state may enter RECOVERY instead of advancing. The orchestrator chooses one action, records
it in `manifest.json.recovery`, and re-enters the same state (never skips forward):

| Action | When | Effect |
| --- | --- | --- |
| `retry` | Transient/tooling failure, or a single analyst/finding rejected for missing evidence | Re-delegate the same state to the same skill, same scope, tighter context manifest |
| `delegate` | The failure is scoped to one sub-unit (one analyst, one epic, one task, one wave's remediation) | Re-delegate only that sub-unit, not the whole phase |
| `spike` | A high-impact `UNKNOWN` blocks the gate | Create `SPIKE-*` per `./shared/epistemics.md` §4, run it, feed `resolved_finding` back, then retry the gate |
| `revise` | An upstream artifact is wrong, not just incomplete (e.g. a boundary is architecturally unsound) | Reopen the *producing* state (not necessarily the current one), update the artifact (new version, old retained per artifact lifecycle), cascade forward |
| `escalate` | No automated action resolves it (a Decision Register item blocking the gate, a guardrail conflict, repeated `retry` failures) | Surface to the user in chat with the specific blocking finding; do not proceed without a human response |

A gate `FAIL` always forces one of these; a gate `CONCERNS` requires
`concerns_acknowledged_by` (`./schemas/gate.schema.json`) recorded before the orchestrator may
proceed without RECOVERY — acknowledgment is either the user in chat or a configured
auto-acknowledge policy; absent either, treat CONCERNS as FAIL.
