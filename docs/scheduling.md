# Scheduling Model

Expands [MODULE-SPECIFICATION.md §20](MODULE-SPECIFICATION.md#20-scheduling-model) and
[DESIGN-BRIEF.md §7](DESIGN-BRIEF.md#7-scheduling-model-deterministic-llm-never-invents-dates).
Implementation: [`skills/bmf-schedule/tools/bmf-schedule.mjs`](../skills/bmf-schedule/tools/bmf-schedule.mjs)
(Node ≥18, zero dependencies). Output contract:
[`schedule.schema.json`](../skills/bmf-orchestrator/references/schemas/schedule.schema.json).

## 1. Division of labor

| Produces | Who |
| --- | --- |
| Work decomposition (epics/stories/tasks/spikes/enablers), `depends_on` edges, three-point estimates (`optimistic`/`likely`/`pessimistic`), `resources` (role list), wave→epic assignment | LLM (`bmf-plan`, `bmf-dependencies` skills), validated against `backlog-item.schema.json` / `dependency.schema.json` / `wave.schema.json` |
| Wave-assignment validation, dates, slack, critical path, Gantt, burn-up | `bmf-schedule.mjs` alone |

The LLM never computes or asserts a date, duration total, or critical path — it hands the tool
`backlog.json` + `dependencies.json` + `waves.json` (+ optional `capacity.json`) in a model
directory and reads back `schedule.json`. This mirrors the artifact protocol's fact/meaning split
(see [artifact-protocol.md](../skills/bmf-orchestrator/references/shared/artifact-protocol.md)).

## 2. Inputs

Read from `<model-dir>`; each may be a bare array or wrapped (`{ items: [...] }`,
`{ edges: [...] }`, `{ waves: [...] }`) — the tool accepts both.

- `backlog.json` — items per `backlog-item.schema.json`: `id`, `kind`
  (`epic|story|task|spike|enabler|...`), `title`, `parent`, `wave` (epics only), `duration`,
  `resources`, `depends_on`, `foundation` (bool, epics), `capability`, `sequence`.
- `dependencies.json` — typed edges per `dependency.schema.json`: `from`, `to`, `type`, optional
  `blocking`, `semantics: PREFERRED_ORDER`.
- `waves.json` — waves per `wave.schema.json`: `id` (`W<n>`), `sequence`, `kind`
  (`foundation|capability`), `epics[]`, `milestone`.
- `capacity.json` (optional) — `{ "<role>": <slots>, ... }`. Its presence is what switches the
  default scheduling mode (§5).

## 3. Algorithm

### 3.1 Leaf extraction

Only `task`, `spike`, `enabler` items are schedulable leaves; `epic`/`story` are rollups with no
independent duration. Every leaf must resolve to a wave via its epic ancestor
(`epicOf` walks `parent` up to an `epic`; `waveOf` looks up that epic in `waves.json`).
A leaf with no resolvable wave is a `SCHEMA` error. A leaf with no `duration` gets a `1d` default
and a `NO_ESTIMATE` info diagnostic (never silently invented — always surfaced).

### 3.2 Container-dependency expansion

`depends_on` and `dependencies.json` edges may reference epics or stories, not just leaves. The
tool expands every container reference to its full leaf set (`leafSet`, DFS over `parent`
children) **before** building the dependency graph — so a `STORY→STORY` edge becomes N×M leaf
edges. Only `leafDeps` (leaf-to-leaf) is used by everything downstream; containers never appear
in the DAG that gets scheduled.

Dependency-type blocking defaults (overridable per-edge with `blocking`):

| Blocking (constrains schedule) | Non-blocking (informational only) |
| --- | --- |
| HARD, TECHNICAL, DATA, ENVIRONMENT, MILESTONE, DECISION | SOFT, ORDERING, BUSINESS, RELEASE |

`semantics: PREFERRED_ORDER` forces non-blocking regardless of type, matching
[DESIGN-BRIEF.md §7](DESIGN-BRIEF.md).

### 3.3 Validations (run before any date is computed)

All diagnostics accumulate in one list; **any** `error`-level diagnostic aborts before scheduling
(exit 1, no `schedule.json` written).

| Code | Check | Level |
| --- | --- | --- |
| `SCHEMA` | missing `id`/`kind`/`title`/wave/epics; duplicate ids | error |
| `MISSING_DEP` | edge or `depends_on` references an unknown item | error |
| `EPIC_SPLIT` | an epic appears in >1 wave, or its inline `wave` disagrees with `waves.json` | error |
| `BACKWARD_DEP` | forward-only invariant violated: `wave(from) > wave(to)`, or same wave with `epic_sequence(from) > epic_sequence(to)` | error |
| `CYCLE` | DFS 3-color cycle detection over the leaf DAG; reports the full cycle chain | error |
| `FOUNDATION_ORDER` | a capability wave's sequence precedes the last foundation wave's sequence | error |
| `FOUNDATION_ORDER` | a `foundation: true` epic sits in a non-foundation wave, or wave 0 isn't `kind: foundation` while foundation items exist | warning |
| `SAME_WAVE_EPIC_DEP` | epic B depends on epic A in the same wave — valid but reduces parallelism | warning |
| `NO_ESTIMATE` | leaf has no `duration` (defaulted to 1d) | info |

The forward-only check (`BACKWARD_DEP`) and epic-atomicity check (`EPIC_SPLIT`) directly enforce
[DESIGN-BRIEF.md §7](DESIGN-BRIEF.md)'s invariants: epics atomic to one wave, `wave(A) ≤ wave(B)`
for `A→B`, and same-wave ties broken by epic sequence.

### 3.4 PERT duration

```
expected = (optimistic + 4 × likely + pessimistic) / 6      # all three present
expected = likely                                            # likely only
expected = (optimistic + pessimistic) / 2                    # both bounds, no likely
expected = 1d                                                 # nothing (NO_ESTIMATE)
```
Every scheduled duration is floored to `0.5d`. Estimate strings are `"<n>d"` (e.g. `"2.5d"`).

### 3.5 Wave barriers and priority

Waves schedule strictly sequentially: wave *N+1*'s `barrier` (earliest start) is wave *N*'s
computed end. Within a wave, leaves are prioritized by **longest downstream path**
(`downstreamLen`, memoized recursion over `dependents`: own duration + best of children) — the
same metric used later to rank critical-path candidacy, so priority and criticality agree.

```mermaid
flowchart LR
    subgraph W0[Wave 0 — Foundation]
        A[leaf] --> B[leaf]
    end
    subgraph W1[Wave 1 — Capability]
        C[leaf] --> D[leaf]
    end
    W0 -- milestone barrier: finish(W0) ≤ start(W1) --> W1
```

### 3.6 Two scheduling modes

Both are always computed for every leaf; `--mode` (or capacity-presence) selects which one
becomes the primary `schedule.json` (§5):

- **`unlimited-capacity`** — forward pass per wave: `start(leaf) = max(barrier, max over same-wave deps of finish(dep))`. No resource contention; this is the theoretical dependency-only critical path and is **always** the source of the reported critical path and slack, regardless of primary mode.
- **`resource-constrained`** — discrete-event greedy list scheduling: at each time step, finish everything ending at `t`, compute in-use capacity per role from running tasks, then start every *ready* leaf (all same-wave deps done) whose `resources` fit remaining `capacity.json` slots, highest-`downstream` first. If nothing can start and nothing is running while work is pending, that is a `SCHEDULER` error (should be unreachable post-validation). Time then jumps to the next task completion.

### 3.7 Backward pass / slack

Per wave, walking waves in reverse: `latest(leaf) = wave_end - duration`, tightened by
`min(latest(dependent) - duration)` over same-wave dependents. Slack is always computed against
the **unlimited-capacity** schedule: `slack(leaf) = latest_unlimited(leaf) - start_unlimited(leaf)`.

### 3.8 Critical path

`leaves` with `|slack| < 1e-6` in the unlimited-capacity schedule, ordered by start time. Reported
in `schedule.json` as `critical_path` and per-task `on_critical_path`, independent of which mode
is primary.

### 3.9 Resource-delay diagnostic

When the primary mode is `resource-constrained`, any leaf starting >5d later than its
unlimited-capacity earliest start gets a `RESOURCE_DELAY` info diagnostic — a proxy for
capacity-induced serialization (see §7 divergences).

## 4. CLI usage

```
node bmf-schedule.mjs <model-dir> [options]

Options:
  --mode <m>       unlimited-capacity | resource-constrained
                    (default: resource-constrained if capacity.json exists, else unlimited-capacity)
  --scenario <s>    label recorded in schedule.json (e.g. conservative | balanced | accelerated)
  --start <date>    program start, YYYY-MM-DD (default 2026-01-05); working-day offsets from here
  --out <dir>       output directory (default <model-dir>/../08-planning)
  --check           validate only — no schedule.json/gantt written

Exit codes: 0 ok · 1 validation errors (diagnostics printed to stderr) · 2 usage/IO error.
```

Fixture example ([`examples/fixtures/legacy-mini/`](../examples/fixtures/legacy-mini/)): W0
Foundation (test infra, strangler routing) → W1 Customer (registration ∥ search) → W2 Orders
(hard-depends on W0's idempotency store and W1's registration fixtures):

```bash
# valid model — produces a full schedule
node skills/bmf-schedule/tools/bmf-schedule.mjs examples/fixtures/legacy-mini/model --out /tmp/bmf-demo

# broken model — backward cross-wave dep + a cycle; must exit 1, no schedule written
node skills/bmf-schedule/tools/bmf-schedule.mjs examples/fixtures/legacy-mini/model-broken --check
```
The valid run reports 3 sequential waves, epic bars overlapping within each wave, and an 8-task
critical path spanning foundation → registration → orders. The broken run must fail with
`BACKWARD_DEP` and `CYCLE` and never emit `schedule.json`.

## 5. Outputs

Written to `<out>/` (default `08-planning/`, per
[output-tree.md](../skills/bmf-orchestrator/references/shared/output-tree.md)):

| File | Content |
| --- | --- |
| `schedule.json` | Per `schedule.schema.json`: `mode`, `scenario`, `start_date`, `capacity`, `tasks[]` (start/end/duration/slack/critical-path flag/wave/epic), `critical_path[]`, `total_duration_days`, `waves[]` (start/end/milestone day), `diagnostics[]` |
| `gantt/executive.mmd` | Mermaid `gantt`: one section per wave, one bar per epic (span = min/max of its leaves), one `milestone` marker at wave end |
| `gantt/engineering.mmd` | Mermaid `gantt`: one section per epic, one bar per leaf task, critical-path tasks tagged `crit`, milestone barrier per wave |
| `gantt/burnup.md` | Markdown table: capabilities migrated per wave, cumulative count, legacy-ownership-remaining % — derived from each epic's `capability` field |

`schedule.json` is the canonical machine artifact (mirrored to `.model/schedule.json` per
[DESIGN-BRIEF.md §13](DESIGN-BRIEF.md)); the `.mmd` files and burn-up are generated views over it,
never a second source of truth.

## 6. Diagnostics vocabulary

`{ level: error|warning|info, code, message, items: [affected ids] }`. Errors block scheduling;
warnings and infos are advisory and still produce a schedule. Full code list is §3.3 plus
`SCHEDULER` (deadlock during resource simulation, error) and `RESOURCE_DELAY` (§3.9, info).

## 7. Scenario support

`capacity.json` is the scenario lever: conservative/balanced/accelerated scenarios are three
capacity files (e.g. `{"backend-developer": 2}` vs `{"backend-developer": 4}`) run through the
same `backlog.json`/`dependencies.json`/`waves.json`, each invocation tagged with `--scenario
<name>` and written to its own `--out` (conventionally
`08-planning/scenarios/<name>/`). The tool does not compare scenarios — the LLM (or a human)
reads the resulting `schedule.json`s side by side; nothing about scenario diffing is deterministic
logic inside `bmf-schedule.mjs`.

## 8. Divergences from spec (implementation notes, not fixed here)

- **`schedule.schema.json` declares `start_day`/`end_day` (tasks and waves) as `integer`; the
  tool emits them rounded to 2 decimal places** (`Math.round(x*100)/100`), which is a float for
  any duration with a fractional PERT result (e.g. `2.5d`). Schema and implementation disagree;
  either the schema should be `number` or the tool should round to whole days.
- **DESIGN-BRIEF.md §7 lists validator checks the tool does not implement as named
  diagnostics**: resource over-allocation (implicitly prevented by the greedy simulation's
  capacity check, never reported as its own code), false epic/story barriers, and
  critical-path inconsistencies have no corresponding diagnostic code. `avoidable serialization`
  and `idle-resource-while-ready-work-exists` are only approximated by the `RESOURCE_DELAY` info
  diagnostic (a >5-day-later-start heuristic), not the two named checks from the schema's own
  code-vocabulary hint (`AVOIDABLE_SERIALIZATION`, `IDLE_RESOURCE` appear in
  `schedule.schema.json`'s `code` description but are never emitted).
