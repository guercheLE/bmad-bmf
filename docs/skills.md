# BMF Skill Taxonomy

Fifteen installable skills implement the BMF lifecycle (see
[DESIGN-BRIEF.md §12](DESIGN-BRIEF.md) for the module tree and
[MODULE-SPECIFICATION.md §13](MODULE-SPECIFICATION.md)). The BMad v6 installer copies only
`skills/` subdirectories that contain a `SKILL.md`, to `{project-root}/_bmad/bmf/<skill>/` — so
anything a skill needs at runtime (patterns, briefs, tool scripts) must live inside that skill's
own directory. Shared single-source-of-truth material (artifact protocol, epistemics,
guardrails, output tree, JSON Schemas, state machine, gates, delegation) lives once under
`bmf-orchestrator/references/` and every other skill references it by installed path — it is
never copied into each skill.

Menu codes, trigger actions, phase ordering, and `preceded-by`/`followed-by` links below are
sourced from [`../skills/module-help.csv`](../skills/module-help.csv), the BMad help-menu
registry; that file is authoritative for the exact strings — this document explains what each
entry means.

## 1. SKILL.md writing conventions

Every skill's `SKILL.md` follows the same shape (per [DESIGN-BRIEF.md §15](DESIGN-BRIEF.md)):

- **Frontmatter**: `name` (matches the `skill` column in `module-help.csv`) and `description` —
  one or two sentences embedding the trigger phrases a user or the orchestrator would say (BMad
  activates skills by semantic match against `description`, not exact command strings).
- **`# Title`** (the `display-name` column) → **`## Overview`** (purpose, entry gate, exit gate)
  → **`## On Activation`**, the fixed sequence every skill runs: (1) load
  `_bmad/config.yaml` + `_bmad/config.user.yaml` if present, read the `bmf` section, fall back
  to `module.yaml` defaults on any missing key — never hard-fail on absent config; (2) detect
  intent (menu code / natural-language trigger / resume flag) and resolve required inputs (path,
  wave number, capability id, scenario) from args or the manifest; (3) check the entry gate
  (previous phase's gate artifact is `PASS` or acknowledged `CONCERNS`; on `FAIL` or missing
  prerequisite, route to RECOVERY instead of proceeding); (4) route to the relevant
  `references/*.md` file(s) for the current step, loaded lazily.
- **Lean body** (~100-150 lines max) — anything longer belongs in `references/`, loaded only
  when that step is reached (progressive disclosure). `bmf-orchestrator/references/` uniquely
  also holds the `shared/` SSOT and the full `schemas/` set that every other skill points into.
- **`## Output`** — every skill ends by returning artifact references plus the gate result, in
  the structured block from
  [artifact-protocol.md §4](../skills/bmf-orchestrator/references/shared/artifact-protocol.md)
  — never inlined content, never a reasoning transcript.

Skills never restate the shared protocol files; they link to
[artifact-protocol.md](../skills/bmf-orchestrator/references/shared/artifact-protocol.md) ·
[epistemics.md](../skills/bmf-orchestrator/references/shared/epistemics.md) ·
[guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md) ·
[output-tree.md](../skills/bmf-orchestrator/references/shared/output-tree.md).

## 2. Taxonomy overview

| Skill | Menu | Phase | Gate(s) produced |
| --- | --- | --- | --- |
| `bmf-setup` | SF | anytime | — (config only) |
| `bmf-orchestrator` | MO | anytime | routes all gates below |
| `bmf-recon` | RC | discovery | RECON |
| `bmf-characterize` | CH | discovery | CHARACTERIZATION |
| `bmf-strategy` | CB | planning | STRATEGY, BOUNDARY |
| `bmf-architect` | TA | planning | ARCHITECTURE |
| `bmf-plan` | MB | planning | BACKLOG |
| `bmf-dependencies` | DM | planning | DEPENDENCY |
| `bmf-schedule` | WS | planning | SCHEDULE |
| `bmf-readiness` | MR | planning | READINESS |
| `bmf-implement` | WE | implementation (per wave) | IMPLEMENTATION |
| `bmf-validate` | WV | implementation (per wave) | VALIDATION, MILESTONE |
| `bmf-cutover` | CO | implementation (per capability) | — (feeds RETIREMENT) |
| `bmf-retire` | LR | implementation | RETIREMENT |
| `bmf-pack-dotnet` | DP | anytime (pack) | — (supplies references) |

Thirteen gates total, matching [DESIGN-BRIEF.md §5](DESIGN-BRIEF.md); `bmf-cutover` and
`bmf-pack-dotnet` produce records/guidance, not gates of their own.

## 3. Per-skill detail

### `bmf-setup` — Setup BMF Module (SF)
- **Purpose**: install or update BMF's `config.yaml`/`config.user.yaml` and BMad help entries —
  the standard BMad module-setup skill, not part of the migration lifecycle itself.
- **Triggers**: "set up BMF", "configure the BMF module", `-H` (headless: apply defaults without
  prompting), or inline `key: value` pairs to skip individual prompts.
- **I/O**: no artifact inputs. Reads prompts from `skills/module.yaml`. Outputs
  `config.yaml`/`config.user.yaml` at `{project-root}/_bmad` with the `bmf_*` keys
  ([DESIGN-BRIEF.md §14](DESIGN-BRIEF.md)). No gate.
- **References carried**: none beyond the copy of `module.yaml` prompt definitions.
- **Delegation**: none — a configuration skill, not a workflow.

### `bmf-orchestrator` — Run Migration Orchestrator (MO)
- **Purpose / triggers**: the stateful entry point — walks `DISCOVER → … → RETIREMENT`, checks
  gates, routes to each phase skill, owns `manifest.json` for resumability. "start a migration",
  "resume the migration", "what's the migration status"; `{path}` on first run, `--resume`,
  `--status`.
- **I/O**: input is a legacy solution/folder path (fresh) or the existing manifest (resume);
  output is `manifest.json` plus the program's accumulating gate history — it holds no phase
  gate of its own, each phase skill reports its own.
- **References / delegation**: `references/shared/` (SSOT), `references/schemas/` (the only
  skill needing the full set), `state-machine.md`, `gates.md`, `delegation.md`. Routes to the
  14 other skills per the `followed-by` chain in `module-help.csv`; never delegates to
  specialist analysts directly — that happens inside each phase skill.

### `bmf-recon` — Reconnaissance (RC)
- **Purpose / triggers**: build the evidence base via parallel specialist analysts, strictly
  read-only ([guardrails.md §1](../skills/bmf-orchestrator/references/shared/guardrails.md)).
  "analyze the legacy system", "run reconnaissance", "inventory this codebase".
- **I/O**: input is the legacy solution/folder path; outputs `EVID-*` evidence plus a system
  model, closed by the RECON gate.
- **References / delegation**: `references/analysts/*.md` — 8 briefs (repository, dotnet,
  webforms, windows-service, database, integration, test, deployment/config-security),
  classified `PARALLEL_SAFE`; a synthesis step merges findings into the system model.

### `bmf-characterize` — Characterization Strategy (CH)
- **Purpose / triggers**: plan characterization test scope, Testcontainers infrastructure, and
  golden-master fixture coverage before any migration work. "plan characterization", "define
  golden masters for X", "what needs a characterization test".
- **I/O**: consumes RECON evidence and the system model; outputs a characterization plan, closed
  by the CHARACTERIZATION gate.
- **References / delegation**: `characterization-strategy.md`, `testcontainers-recipes.md`
  (technology-neutral; packs extend it). Builds on the RECON test analyst's findings; raises a
  Spike (per [epistemics.md §4](../skills/bmf-orchestrator/references/shared/epistemics.md))
  whenever a behavior is critical but unobserved, rather than guessing.

### `bmf-strategy` — Capabilities & Boundaries (CB)
- **Purpose / triggers**: map business capabilities and assign each a migration boundary and
  strangler mode (routing / scheduling-ownership / capability, per
  [DESIGN-BRIEF.md §2.1](DESIGN-BRIEF.md)). "map the capabilities", "define migration
  boundaries", "pick a strangler strategy for X".
- **I/O**: consumes the system model and characterization plan; outputs the capability map
  (`capability.schema.json`) and boundaries (`boundary.schema.json`), closed by **two** gates —
  STRATEGY and BOUNDARY.
- **References / delegation**: `capability-mapping.md`, `strangler-modes.md`.
  capability-analyst (identification) and strangler-strategist (per-capability mode + rationale).

### `bmf-architect` — Target Architecture (TA)
- **Purpose / triggers**: produce target/transitional architecture options with ADRs and
  Decision Register entries — never a single prescribed frontend/scheduler/database
  ([guardrails.md §3](../skills/bmf-orchestrator/references/shared/guardrails.md)). "propose
  target architecture", "generate ADRs for X", "what are our workload mechanism options".
- **I/O**: consumes the capability map and boundaries; outputs architecture options plus ADRs
  and `DEC-*` entries (`decision.schema.json`), closed by the ARCHITECTURE gate.
- **References / delegation**: `architecture-options.md`, `adr-template.md`,
  `workload-mechanism-map.md` (SCHEDULED/EVENT-DRIVEN/QUEUE-DRIVEN/… → candidate mechanisms,
  per [DESIGN-BRIEF.md §11](DESIGN-BRIEF.md)). migration-architect, data-architect,
  integration-architect, testing-architect.

### `bmf-plan` — Migration Backlog (MB)
- **Purpose / triggers**: generate the Program → Wave → Epic → Story → Task backlog plus Spikes
  and Enablers, each with acceptance criteria and DoR/DoD. "generate the backlog", "create
  epics and stories for X", "what enablers does Wave 0 need".
- **I/O**: consumes architecture options/ADRs, capability map, boundaries; outputs the backlog
  (`backlog-item.schema.json`), closed by the BACKLOG gate.
- **References / delegation**: `dor-dod.md`, `backlog-patterns.md` (capability-lifecycle
  DISCOVER→…→RETIRE templates). epic-planner, story-planner, task-planner; classify items
  Epic/Story/Task/Spike/Enabler and enforce "Wave 0 is Foundation" at draft time.

### `bmf-dependencies` — Dependency Modeling (DM)
- **Purpose / triggers**: build and validate the typed dependency DAG across the backlog. "model
  the dependencies", "validate the DAG", "why is EPIC-004 blocked".
- **I/O**: consumes the backlog; outputs the dependency graph (`dependency.schema.json`), closed
  by the DEPENDENCY gate.
- **References / delegation**: `dependency-types.md` (HARD/SOFT/ORDERING/TECHNICAL/DATA/
  BUSINESS/ENVIRONMENT/RELEASE/MILESTONE), `dag-validation-rules.md`. dependency-analyst
  proposes edges; the deterministic DAG validator rejects cycles, backward deps, and missing
  references before the gate can pass.

### `bmf-schedule` — Wave Scheduling & Gantt (WS)
- **Purpose / triggers**: deterministically assign waves, compute critical path, generate
  Gantt/burn-up — the LLM never invents a date ([DESIGN-BRIEF.md §7](DESIGN-BRIEF.md)).
  "schedule the waves", "generate the Gantt chart", `--scenario
  conservative|balanced|accelerated`.
- **I/O**: consumes the dependency graph, backlog, team-capacity/constraints; outputs
  `schedule.json` and Mermaid Gantt files (executive/engineering/burn-up), closed by the
  SCHEDULE gate.
- **References / delegation**: `tools/bmf-schedule.mjs` — the deterministic scheduler script,
  already present at `../skills/bmf-schedule/tools/bmf-schedule.mjs` — plus `scenarios.md`. LLM
  decomposition/estimation happened upstream; this skill's only "delegate" is the tool call
  itself, followed by a critical-path-analyst review of its diagnostics (cycles, epic-split,
  foundation-order violations, avoidable serialization).

### `bmf-readiness` — Migration Readiness (MR)
- **Purpose / triggers**: pre-flight check before Wave 0 executes — enablers complete, Decision
  Register entries resolved for anything the wave depends on, rollback/observability verified.
  "assess readiness", "are we ready to start implementation", "pre-flight wave 1".
- **I/O**: consumes `schedule.json`, the Decision Register, backlog DoR status; output is the
  READINESS gate — no new artifact family, a checklist evaluation.
- **References / delegation**: `readiness-checklist.md`. No delegation — a deterministic
  checklist run by the skill itself; escalates unresolved blockers to RECOVERY rather than
  waiving them.

### `bmf-implement` — Wave Execution (WE)
- **Purpose / triggers**: execute one wave — the migration dev loop per task (characterize →
  implement → differential test → review → validate parity). "execute wave 1", "start
  implementation for wave {N}", "run the dev loop on TASK-004.002.001".
- **I/O**: consumes the wave's epics/stories/tasks, architecture decisions, characterization
  plan; outputs implementation artifacts (code changes + per-task evidence), closed by the
  IMPLEMENTATION gate. First phase permitted to modify source
  ([guardrails.md §1](../skills/bmf-orchestrator/references/shared/guardrails.md)), scoped to
  the active wave's stories/tasks only.
- **References / delegation**: `dev-loop.md`, `patterns/*.md` (technology packs contribute
  tech-specific ones). `migration-dev`, invoked per task within the resource-constrained
  schedule (typed capacity, e.g. backend/qa pools).

### `bmf-validate` — Wave Validation & Milestone (WV)
- **Purpose / triggers**: validate a completed wave (differential, integration, data
  reconciliation, rollback) and run the transactional milestone decision. "validate wave 1",
  "run the milestone decision for wave {N}".
- **I/O**: consumes implementation artifacts and golden-master fixtures; outputs the VALIDATION
  gate plus the MILESTONE transaction (`OPEN → VALIDATING → PASS|FAIL → CLOSED`; only `CLOSED`
  activates the next wave, per
  [artifact-protocol.md §6 rule 11](../skills/bmf-orchestrator/references/shared/artifact-protocol.md)).
- **References / delegation**: `differential-validation.md`, `milestone-transaction.md`.
  differential-validator, integration-validator, data-reconciliation-validator,
  rollback-validator — validation runs in parallel; the milestone decision is sequential and
  exclusive-locked.

### `bmf-cutover` — Cutover (CO)
- **Purpose / triggers**: shadow → switch → observe — transfer production ownership of a
  capability from legacy to modern, reversibly during the observation window. "cut over
  capability X", "start shadow mode for X", "switch ownership for X".
- **I/O**: consumes a capability's validated implementation from a `CLOSED` milestone; outputs
  per-capability cutover records. No dedicated gate (CO is not one of the 13
  [DESIGN-BRIEF.md §5](DESIGN-BRIEF.md) gates) — its records are required evidence for the
  later RETIREMENT gate.
- **References / delegation**: `shadow-switch-observe.md`. cutover-coordinator — runs the
  shadow-mode comparator, executes the ownership switch, monitors the observation window before
  handing off to `bmf-retire`.

### `bmf-retire` — Legacy Retirement (LR)
- **Purpose / triggers**: plan and execute retirement of legacy components once their
  capabilities are validated in production — switch → observe → disable → remove references →
  delete. "retire legacy component X", "run the retirement plan", "is anything still on the
  legacy path".
- **I/O**: consumes cutover records and observation-window results; outputs the retirement plan,
  closed by the RETIREMENT gate, which verifies nothing meaningful remains on the legacy path.
- **References / delegation**: `retirement-checklist.md`. retirement-planner; every legacy
  component identified in RECON gets a retirement item
  ([DESIGN-BRIEF.md §6](DESIGN-BRIEF.md)) tracked to completion here.

### `bmf-pack-dotnet` — .NET Technology Pack (DP)
- **Purpose / triggers**: load .NET Framework modernization intelligence — detection
  signatures, WebForms/WCF/ASMX/Windows Service patterns, workload→mechanism mappings,
  Testcontainers recipes — without altering the core methodology (Technology Pack model,
  [MODULE-SPECIFICATION.md §28](MODULE-SPECIFICATION.md)). "load the .NET pack"; more commonly
  invoked implicitly once recon detects a .NET Framework/WebForms/WCF/Windows Service signature.
- **I/O**: no artifact input/output of its own — supplies reference material other skills
  consume. No gate.
- **References / delegation**: `detection-signatures.md`, `webforms-patterns.md`,
  `wcf-asmx-patterns.md`, `windows-service-patterns.md`, `workload-mechanism-map.md`,
  `testcontainers-recipes.md`. No delegation of its own; extends `bmf-recon`'s
  dotnet/webforms/windows-service analysts, `bmf-architect`'s roles, and `bmf-implement`'s
  `migration-dev` with pack-specific patterns. Future packs (Java, PHP, Python 2→3,
  database-only, infrastructure) plug in the same way, one skill per pack.

## 4. Cross-references

State machine/gate mechanics: `state-machine.md`, `gates.md`
([MODULE-SPECIFICATION.md §15-16](MODULE-SPECIFICATION.md)). Subagent role catalogue:
`agents.md` (§12). Phase → skill workflow definitions: `workflows.md` (§14). Backlog item types
and DoR/DoD in full: `backlog-model.md`. Scheduler internals: `scheduling.md`. Technology Pack
contract: `technology-packs.md`.
