# BMF Orchestrator State Machine

The `bmf-orchestrator` skill owns one program-level state machine per target-project run. Every
transition is **gate-controlled** ([gate.schema.json](../skills/bmf-orchestrator/references/schemas/gate.schema.json)),
every state is **resumable** from `manifest.json`, and any state can escalate to **RECOVERY**.
See [DESIGN-BRIEF.md §4](DESIGN-BRIEF.md) for the authoritative state list and
[MODULE-SPECIFICATION.md §15](MODULE-SPECIFICATION.md) for the contract this document expands.

Two lifecycles exist and must not be confused: this document describes the **program-level**
state machine (below). A separate, smaller **per-capability lifecycle** — DISCOVER →
CHARACTERIZE → ISOLATE → IMPLEMENT → VERIFY → SHADOW → SWITCH → OBSERVE → RETIRE — runs *inside*
the IMPLEMENT/VALIDATE states for each capability being migrated in the active wave (see
[DESIGN-BRIEF.md §6](DESIGN-BRIEF.md)). Its stage names overlap with program-level state names by
coincidence of vocabulary, not by shared mechanics; details belong in
[implementation-lifecycle.md](implementation-lifecycle.md).

## 1. Diagram

```mermaid
stateDiagram-v2
    [*] --> DISCOVER
    DISCOVER --> ANALYZE
    ANALYZE --> CHARACTERIZE: RECON gate
    CHARACTERIZE --> STRATEGIZE: CHARACTERIZATION gate
    STRATEGIZE --> ARCHITECT: STRATEGY gate
    ARCHITECT --> BOUNDARIES: ARCHITECTURE gate
    BOUNDARIES --> PLAN: BOUNDARY gate
    PLAN --> DEPENDENCIES: BACKLOG gate
    DEPENDENCIES --> SCHEDULE: DEPENDENCY gate
    SCHEDULE --> READINESS: SCHEDULE gate
    READINESS --> WaveLoop: READINESS gate

    state WaveLoop {
        [*] --> WAVE_READY
        WAVE_READY --> IMPLEMENT: READINESS gate (phase=WAVE_READY:Wn)
        IMPLEMENT --> VALIDATE: IMPLEMENTATION gate
        VALIDATE --> MILESTONE: VALIDATION gate
        MILESTONE --> WAVE_READY: CLOSED, more waves remain
        MILESTONE --> [*]: CLOSED, last wave
    }

    WaveLoop --> CUTOVER
    CUTOVER --> RETIREMENT: MILESTONE gate (phase=CUTOVER) + human switch approval
    RETIREMENT --> [*]: RETIREMENT gate

    STRATEGIZE --> RECOVERY: FAIL
    IMPLEMENT --> RECOVERY: FAIL
    RECOVERY --> STRATEGIZE: retry / resume same state
    note right of RECOVERY
      Every state may enter RECOVERY on a FAIL
      gate or agent failure. Recovery resumes
      the SAME state — it never skips forward.
    end note
```

The diagram omits a RECOVERY arrow from every state for legibility; the rule is universal (§4).

## 2. States

Gate categories are the 13 in `gate.schema.json`. Two program-level states have no
uniquely-named category: they reuse the semantically nearest one, disambiguated by the gate's
`phase` field — `WAVE_READY` reuses `READINESS` (it is the same go/no-go check, scoped to one
wave's `entry_criteria`); `CUTOVER` reuses `MILESTONE` (a cutover switch is itself a transactional
decision, and [MODULE-SPECIFICATION.md §26](MODULE-SPECIFICATION.md) groups milestone decisions and cutover
switches as the same class of human approval).

| State | Purpose | Owning skill | Inputs | Outputs | Exit gate |
|---|---|---|---|---|---|
| **DISCOVER** | Deterministic inventory of the target repo (filesystem, solution/project, packages, entry points, git history) | `bmf-recon` | target repository (read-only), `bmf_target_framework` config | `EVID-*` evidence, raw specialist findings | none (internal step; folds into RECON) |
| **ANALYZE** | Synthesize discovery into a system-level current-state model | `bmf-recon` | `EVID-*`, raw findings | `ART-SYSTEM-*` (system overview), `01-current-state/*` | **RECON** |
| **CHARACTERIZE** | Freeze observed legacy behavior; classify intentional / accidental-depended-upon / bug | `bmf-characterize` | `ART-SYSTEM-*`, `ART-RECON-*` | golden-master fixtures, `ART-CHAR-*` behavior catalog | **CHARACTERIZATION** |
| **STRATEGIZE** | Capability mapping + strangler-mode assignment (routing / scheduling / capability) | `bmf-strategy` | `ART-SYSTEM-*`, `ART-CHAR-*` | `ART-CAP-*` (`capability.schema.json`), `02-capabilities/*` | **STRATEGY** |
| **ARCHITECT** | Target + transitional architecture; evaluated options for undecided tech | `bmf-architect` | `ART-CAP-*`, `ART-SYSTEM-*` | `ART-ARCH-*`, `DEC-*` (`decision.schema.json`), `03-target/*` | **ARCHITECTURE** |
| **BOUNDARIES** | Migration slice boundaries + rollback strategy per capability | `bmf-strategy` | `ART-CAP-*`, `ART-ARCH-*` | `ART-BOUND-*` (`boundary.schema.json`), `04-migration/*` | **BOUNDARY** |
| **PLAN** | Decompose into Epics/Stories/Tasks + Spikes/Enablers with DoR/DoD | `bmf-plan` | `ART-BOUND-*`, `ART-ARCH-*`, `DEC-*` | `EPIC-*`/`STORY-*`/`TASK-*`/`SPIKE-*` (`backlog-item.schema.json`), `07-backlog/*` | **BACKLOG** |
| **DEPENDENCIES** | Build and validate the typed dependency DAG | `bmf-dependencies` | backlog items | `dependency-graph.json` (`dependency.schema.json`) | **DEPENDENCY** |
| **SCHEDULE** | Deterministic wave assignment, dates, slack, critical path, Gantt | `bmf-schedule` | dependency graph, backlog, `team-capacity.yaml`, `constraints.yaml` | `schedule.json` (`schedule.schema.json`), `W*` waves (`wave.schema.json`), `08-planning/gantt/*.mmd` | **SCHEDULE** |
| **READINESS** | Program-level go/no-go (environments, tooling, capacity) | `bmf-readiness` | `schedule.json`, waves | readiness record | **READINESS** |
| **WAVE_READY** *(per wave)* | Wave-scoped go/no-go against `wave.entry_criteria` and the predecessor wave's `MILESTONE = CLOSED` | `bmf-readiness` (lightweight, per-wave) | active `wave.schema.json`, predecessor milestone state | wave activation record | **READINESS** (phase=`WAVE_READY:Wn`) |
| **IMPLEMENT** *(per wave)* | Runs the per-capability migration dev loop (§6 brief) for every epic in the wave | `bmf-implement` | wave's `EPIC-*`/`STORY-*`/`TASK-*`, `ART-ARCH-*`, characterization fixtures | code changes (wave scope only), differential test results | **IMPLEMENTATION** |
| **VALIDATE** *(per wave)* | Integration / differential / shadow-mode validation across the wave | `bmf-validate` | implementation outputs, fixtures | validation reports, shadow-mode comparison results | **VALIDATION** |
| **MILESTONE** *(per wave)* | Transactional wave-closing decision | `bmf-validate` | `milestone.schema.json` `required_checks` + `check_results` | milestone decision `OPEN→VALIDATING→PASS\|FAIL→CLOSED` | **MILESTONE** |
| **CUTOVER** | Program-level final ownership transfer once every wave's milestone is `CLOSED` | `bmf-cutover` | all `MILESTONE = CLOSED`, shadow-mode results, human switch approvals | cutover/ownership-transfer records | **MILESTONE** (phase=`CUTOVER`) |
| **RETIREMENT** | Confirm nothing meaningful remains on the legacy path; execute deletions | `bmf-retire` | cutover records, Retirement Plan items | disable/remove/delete records | **RETIREMENT** |

## 3. Transition rules

1. **DISCOVER → READINESS is strictly linear.** Each state exits through exactly one gate;
   `PASS` advances, `CONCERNS` advances only after `concerns_acknowledged_by` is recorded on the
   gate artifact, `FAIL` blocks and routes to RECOVERY.
2. **The wave loop is sequential across waves, parallel inside them.** Per
   [wave.schema.json](../skills/bmf-orchestrator/references/schemas/wave.schema.json)
   `dependency_policy: barrier`: `finish(milestone Wn) ≤ start(Wn+1)`. Epics within a wave, and
   tasks within an epic, run `PARALLEL_SAFE` where the DAG and resource capacity allow
   ([guardrails.md §5](../skills/bmf-orchestrator/references/shared/guardrails.md)); no wave-level
   parallelism ever ([guardrails.md §8](../skills/bmf-orchestrator/references/shared/guardrails.md)).
3. **W0 is always Foundation.** The scheduler refuses to place a business-capability epic before
   its required shared/enterprise Enablers complete ([DESIGN-BRIEF.md §2](DESIGN-BRIEF.md)); this
   is enforced at SCHEDULE, not at WAVE_READY — by the time a wave reaches WAVE_READY the ordering
   is already structurally guaranteed.
4. **CUTOVER and RETIREMENT run once**, after the wave loop's terminal `MILESTONE = CLOSED`, not
   per wave — per-capability switch/observe/retire already happened inside each wave's
   IMPLEMENT/VALIDATE (per-capability lifecycle, §0 above). Program-level CUTOVER/RETIREMENT close
   out anything that spans waves: shared infrastructure decommission, final routing cleanup,
   confirming no orphaned capability was left mid-migration.
5. **A FAIL never silently skips a state.** RECOVERY always resumes the *same* state that failed;
   there is no "skip and continue" transition anywhere in the machine.

## 4. Reaction to findings: unknown → spike → resume

Any agent delegated during any state may register an `UNKNOWN-*`
(`unknown.schema.json`). What happens next depends on what the unknown blocks:

- **Blocks the current state's own exit gate** (e.g. a capability boundary cannot be drawn
  without the answer): the orchestrator suspends the current state, routes to RECOVERY with
  action `create spike`, delegates the `SPIKE-*` as its own bounded investigation (own `EVID-*`),
  then on resolution sets `UNKNOWN-*.status = resolved` with `resolved_finding`, revises the
  dependent artifact as a **new version** (artifacts are immutable once committed —
  [artifact-protocol.md §2](../skills/bmf-orchestrator/references/shared/artifact-protocol.md)),
  and re-evaluates the same state's exit gate. The state machine does not advance until this
  resolves.
- **Blocks only a downstream backlog item** (typically found during PLAN/DEPENDENCIES/IMPLEMENT):
  the current state's own gate may still `PASS`/`CONCERNS`. The unknown's `blocks: [...]` list
  keeps those backlog items out of the schedulable set — DEPENDENCIES and SCHEDULE treat a
  high-severity open Unknown as a hard constraint on its dependents, never as an assumption to
  paper over ([epistemics.md §4](../skills/bmf-orchestrator/references/shared/epistemics.md)).
  The item schedules only once the linked `SPIKE-*` resolves and a later phase re-run picks it up.

Either way, uncertainty is never converted into fake certainty: a Spike investigates, it does not
guess ([DESIGN-BRIEF.md §6](DESIGN-BRIEF.md)).

## 5. RECOVERY

RECOVERY is not a phase with its own gate — it is the universal failure handler reachable from
every state. On entry the orchestrator picks one action, in order of preference:

1. **Retry** — transient failure (tool error, delegate timeout); re-run the same delegation.
2. **Delegate to a different specialist** — the failure was specific to one analyst/agent role.
3. **Create a Spike** — the failure is a knowledge gap (§4).
4. **Revise an artifact** — the gate FAILed on a produced artifact's content; commit a new
   version and re-submit to the gate.
5. **Escalate to human** — none of the above apply, or a Decision Register item blocks progress
   ([guardrails.md §3](../skills/bmf-orchestrator/references/shared/guardrails.md)).

After the chosen action completes, control returns to the state that failed, which re-evaluates
its exit gate from scratch. RECOVERY never advances the state machine on its own.

## 6. Persistence and resumability

State lives in `{bmf_output_folder}/manifest.json`
([output-tree.md](../skills/bmf-orchestrator/references/shared/output-tree.md)), written
atomically after every completed step. The fields the state machine specifically depends on:

```jsonc
{
  "current_state": "IMPLEMENT",          // one of the states in §2
  "active_wave": "W1",                   // null outside the wave loop
  "last_completed_step": "STORY-004.3 differential tests passing",
  "gate_history": [                      // append-only; one entry per gate.schema.json evaluation
    { "gate": "RECON", "status": "PASS", "evaluated_at": "…" },
    { "gate": "READINESS", "status": "CONCERNS", "concerns_acknowledged_by": "…" }
  ],
  "open_unknowns": ["UNKNOWN-014"],
  "open_spikes": ["SPIKE-017"]
}
```

Resumability rules:

- On startup the orchestrator reads `manifest.json` and re-enters `current_state`; it never
  restarts from DISCOVER.
- Nothing is re-derived. Before delegating, the orchestrator checks the artifact registry for
  artifacts the current state would have already produced (matched by producer + inputs); a crash
  mid-state resumes from `last_completed_step`, not from the state's beginning.
- Completed states are not replayed: their canonical artifacts are immutable
  (concurrency rule 3) and their `gate_history` entries stand as the audit record.
- A crash during a transactional transition (MILESTONE, or CUTOVER reusing the same mechanic)
  leaves the lease-protected lock to expire (concurrency rule 7); the resumed orchestrator finds
  the milestone still `OPEN` or `VALIDATING` and re-drives it from there — `CLOSED` is only ever
  reached once, deliberately.
- Wave-level resumability is independent per wave: `active_wave` plus each wave's own
  WAVE_READY/IMPLEMENT/VALIDATE/MILESTONE progress (tracked against that wave's artifacts) means
  resuming mid-wave never touches an earlier, already-`CLOSED` wave.

## 7. Cross-references

- Gate contract and per-gate criteria: [gates.md](gates.md),
  [gate.schema.json](../skills/bmf-orchestrator/references/schemas/gate.schema.json)
- Artifact identity, versioning, lifecycle: [artifact-protocol.md](../skills/bmf-orchestrator/references/shared/artifact-protocol.md)
- Epistemic labels and evidence discipline: [epistemics.md](../skills/bmf-orchestrator/references/shared/epistemics.md)
- Read-only/secrets/human-decision rules: [guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md)
- Output tree and `manifest.json` location: [output-tree.md](../skills/bmf-orchestrator/references/shared/output-tree.md)
- Wave/milestone schemas: `wave.schema.json`, `milestone.schema.json`
- Per-capability lifecycle detail: [implementation-lifecycle.md](implementation-lifecycle.md)
- Phase → skill workflow detail: [workflows.md](workflows.md)
