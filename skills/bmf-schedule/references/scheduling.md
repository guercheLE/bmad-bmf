# Deterministic Scheduling (SCHEDULE, step 2)

Runs `tools/bmf-schedule.mjs` — the only component that may produce a date, a slack value, a
critical path, or a Gantt chart. **The LLM never invents, edits, or hand-patches `schedule.json`
or any `.mmd` file** (`DESIGN-BRIEF.md` §7). This step's job is to feed the tool correct inputs,
run it, read its output and diagnostics, and iterate the *wave grouping* (never the tool's
computed numbers) until it validates.

## 1. Precondition

`.model/waves.json` exists (from `./waves.md`) and every epic in `.model/backlog.json` resolves
to exactly one wave. `.model/dependencies.json` and `.model/backlog.json` are unchanged since the
`DEPENDENCY` gate — this step never edits either file; only `.model/waves.json` and
`.model/capacity.json` are within its authority to change.

## 2. Gather team capacity — never fabricated

1. Look for `08-planning/team-capacity.yaml` (role → available headcount, e.g.
   `backend-developer: 4`, `qa-engineer: 2`) already supplied by the user/config. If present, use
   it as-is.
2. If absent, ask the user for capacity by role, or read it from
   `{project-root}/_bmad/config.yaml` if a project-level default was configured. **Do not invent
   role counts.** If no number is obtainable, do not fabricate one — proceed with
   `unlimited-capacity` mode only (§4), record `08-planning/constraints.yaml` noting capacity is
   unspecified, and file an `UNKNOWN-...` (`epistemics.md` §4: "team capacity not supplied;
   resource-constrained schedule cannot be produced") that the `SCHEDULE` gate reports as a
   `CONCERNS` finding, not a silent gap.
3. Also gather `08-planning/constraints.yaml` if any (holidays, planned PTO, environment
   availability windows) — these adjust scenario capacity in §3, never the tool's date math
   directly (the tool only understands working-day offsets from `--start`).

## 3. Build scenario capacity files

Three scenarios, each a `{role: slots}` object per `schedule.schema.json`'s `capacity` shape,
derived from `team-capacity.yaml` — never independently guessed:

- `08-planning/scenarios/balanced.yaml` — `team-capacity.yaml` as supplied, unmodified. This is
  the default scenario when the user does not name one.
- `08-planning/scenarios/conservative.yaml` — reduced capacity accounting for the constraints
  gathered above (e.g. subtract known PTO/holiday overlap from each role's slots, or apply an
  explicit buffer factor the user names — never a made-up percentage). If no constraint data
  exists to justify a reduction, `conservative` equals `balanced` and the file notes why.
- `08-planning/scenarios/accelerated.yaml` — increased capacity only when the user has named an
  actual source of extra capacity (contractors, a second shift, reassigned staff) — record that
  source in the file. Never scale capacity by an arbitrary multiplier with no cited reason.

Each scenario file is a capacity assumption input, not a forecast — the tool computes what that
capacity assumption implies for dates.

## 4. Run the tool

Exact CLI (Node ≥ 18, zero dependencies — `tools/bmf-schedule.mjs` header comment):

```
node {project-root}/_bmad/bmf/bmf-schedule/tools/bmf-schedule.mjs <model-dir> \
  --mode <unlimited-capacity|resource-constrained> \
  --scenario <conservative|balanced|accelerated> \
  --start <YYYY-MM-DD> \
  --out <output-dir> \
  [--check]
```

- `<model-dir>` must contain `backlog.json`, `dependencies.json`, `waves.json` (and optionally
  `capacity.json`) with **exactly those file names** — point it at `{bmf_output_folder}/.model/`
  directly, since `.model/backlog.json`, `.model/dependencies.json`, and `.model/waves.json`
  already carry the required names. Before each scenario run, copy the selected scenario's
  capacity object (converted from its `.yaml` to plain JSON) to `.model/capacity.json`; omit the
  file entirely to force `unlimited-capacity` mode when no team capacity was obtainable (§2.2).
- `--mode`: `resource-constrained` whenever `capacity.json` is present and meaningful;
  `unlimited-capacity` otherwise, or explicitly to see the theoretical dependency-only critical
  path alongside a resource-constrained comparison.
- `--start`: the program's real intended start date, supplied by the user/config — **never a
  placeholder the LLM picks on its own**; if genuinely unknown, ask rather than default silently
  (the tool itself defaults to `2026-01-05` only as a last resort for `--check`-only exploratory
  runs, never for a published schedule).
- `--out`: a scratch directory (e.g. under the skill's temp workspace) for exploratory/comparison
  runs across scenarios; only the final, selected run writes `--out {bmf_output_folder}/
  08-planning`.
- `--check`: validate only, no file output — use this for every exploratory and iteration run
  (§5); drop it only for the final publishing run (§6).

**Exploration**: run all three scenarios with `--check` first (each against its own
`capacity.json`) to compare `total_duration_days`, critical-path length, and diagnostic counts
from the tool's stdout summary line. Pick the scenario to publish: the user's explicit
`--scenario` argument if given, else `balanced` by default. Do not average or blend scenario
outputs — publish exactly one tool run's output as the canonical schedule.

## 5. Interpret diagnostics and iterate

Every diagnostic (`schedule.schema.json`'s `diagnostics[]`, printed to stderr as
`[LEVEL] CODE: message`) falls into one of three levels:

| Level | Codes (non-exhaustive) | Action |
| --- | --- | --- |
| `error` (exit code 1, no schedule produced) | `SCHEMA`, `MISSING_DEP`, `EPIC_SPLIT`, `BACKWARD_DEP`, `CYCLE`, `FOUNDATION_ORDER` (blocking form), `SCHEDULER` (genuine deadlock) | **Revise `.model/waves.json` only** — never edit `dependencies.json`/`backlog.json` (those are frozen by the `DEPENDENCY` gate) and never hand-edit the tool's output. `EPIC_SPLIT`/`BACKWARD_DEP` mean the wave grouping violates the forward-only invariant — move the offending epic to a wave that respects `wave(A) ≤ wave(B)`. `CYCLE`/`MISSING_DEP` at this stage indicate a gap upstream — report `RECOVERY` naming it rather than silently repairing the dependency graph (`DESIGN-BRIEF.md` §7). Re-run with `--check` after each fix. |
| `warning` | `FOUNDATION_ORDER` (advisory form), `SAME_WAVE_EPIC_DEP` | Consider revising the wave grouping (e.g. `SAME_WAVE_EPIC_DEP` suggests moving the dependent epic to a later wave to restore parallelism) but a warning does not block — if the grouping is deliberate (a documented release reason), keep it and carry the warning into the gate as a `CONCERNS` finding with rationale. |
| `info` | `NO_ESTIMATE`, `RESOURCE_DELAY` | Informational; surface in the gate's `findings` for visibility (e.g. tasks defaulted to 1-day estimates, or resource contention delayed a task beyond its dependency-earliest start) — never blocks. |

Bound the iteration loop: revise and re-`--check` up to a handful of times; if `error`-level
diagnostics persist beyond that, stop and report `RECOVERY` with the unresolved diagnostics
rather than looping indefinitely or forcing an invalid placement.

## 6. Publish

Once `--check` is clean (or only `warning`/`info` diagnostics remain) for the selected scenario,
re-run **without** `--check` and with `--out {bmf_output_folder}/08-planning`. This writes:

- `08-planning/schedule.json` (per `schedule.schema.json`) — mirror to `.model/schedule.json`.
- `08-planning/gantt/executive.mmd` — one bar per epic, milestone per wave.
- `08-planning/gantt/engineering.mmd` — one bar per task, sections per epic, critical path marked
  (`crit,` in the Mermaid syntax).
- `08-planning/gantt/burnup.md` — capability burn-up per wave, legacy-ownership-remaining column.

Update `registry/index.json` atomically for these artifacts; update `manifest.json`'s
last-completed step.

## 7. SCHEDULE gate

Evaluate against `gate.schema.json`, `gate: SCHEDULE`, using `gates.md` §8's criteria:

- **PASS**: `schedule.json` was produced by this run of the tool (cite the run, never assert it);
  no resource type over-allocated beyond `team-capacity.yaml` in any wave; no unresolved
  `AVOIDABLE_SERIALIZATION`-class warning (`SAME_WAVE_EPIC_DEP`) without documented rationale; no
  idle-resource-while-ready-work window on the critical path; the critical path is internally
  consistent (`schedule.json`'s `tasks[].on_critical_path` agrees with `critical_path[]`).
- **CONCERNS**: e.g. capacity was unobtainable and only `unlimited-capacity` mode ran (§2.2's
  `UNKNOWN-...`), or a `warning`-level diagnostic was kept with rationale — record
  `concerns_acknowledged_by`.
- **FAIL**: the iteration loop (§5) exhausted without a clean `--check`, or an `error`-level
  diagnostic was worked around by editing tool output instead of the wave grouping.

Persist under `gates/SCHEDULE-*.json`. `FAIL` blocks the transition to `bmf-readiness`
(`guardrails.md` §8); `PASS`/acknowledged `CONCERNS` hands off to `bmf-orchestrator`, which routes
to `bmf-readiness:assess`.
