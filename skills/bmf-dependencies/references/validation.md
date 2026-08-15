# Dependency Validation

Runs the deterministic validator over the edge list Modeling (`./modeling.md`) produced, and
repair-loops until it is clean. **The LLM never eyeballs the DAG for cycles or backward edges —
the tool proves it** (`epistemics.md` §6). This command reads only files under
`{bmf_output_folder}/.model/` and the BMF module's own tool script; it never touches the target
repository, so running it does not violate the read-only guardrail (`guardrails.md` §1).

## 1. Preconditions

`bmf-schedule.mjs --check` requires `backlog.json`, `dependencies.json`, and `waves.json` to all
exist in the model directory (it is not optional-tolerant of a missing `waves.json`). At the
DEPENDENCIES state, epic-to-wave *membership* already exists — `bmf-plan` sets each epic's
`wave` field (`backlog-item.schema.json`) honoring the foundation-first rule
(`DESIGN-BRIEF.md` §2); `bmf-schedule` later computes *dates* from that membership, it does not
invent the membership itself. Before running `--check`:

1. If `.model/waves.json` does not exist yet, derive a minimal one: group backlog epics by their
   `wave` field into `wave.schema.json`-shaped entries (`id`, `sequence`, `name`, `epics`,
   `kind: foundation|capability`, `milestone`). This is a mechanical aggregation, not a planning
   decision — do not reassign any epic's wave while building it.
2. If any epic lacks a `wave` field, that is a gap outside this skill's scope — do not guess a
   wave. Report it as a finding and route back to `bmf-plan`/`bmf-schedule` rather than
   fabricating an assignment.

## 2. Run

```
node {project-root}/_bmad/bmf/bmf-schedule/tools/bmf-schedule.mjs {bmf_output_folder}/.model --check
```

Exit codes: `0` = structurally valid (proceed to gate `PASS`/`CONCERNS`); `1` = validation errors
(repair loop, §4); `2` = usage/IO error (a required file is missing/malformed — fix the input,
this is not a DAG defect). Capture stdout and stderr; every `diag` line printed to stderr is one
finding, formatted `[LEVEL] CODE: message`.

## 3. Diagnostic codes and repairs

| Code | Level | Meaning | Repair |
| --- | --- | --- | --- |
| `SCHEMA` | error | A backlog item or edge is missing required fields, or an id is duplicated. | Fix the offending item/edge at its source (`.model/backlog.json` or `.model/dependencies.json`). |
| `MISSING_DEP` | error | An edge or `depends_on` references an id absent from `backlog.json`. | Fix a typo'd id; if the referenced item genuinely doesn't exist yet, route back to `bmf-plan` to add it — do not invent the item here. If the edge is stale/obsolete, remove it and note why. |
| `EPIC_SPLIT` | error | An epic appears in two waves (declared `wave` field disagrees with `waves.json`, or duplicate membership). | Epics are atomic to one wave (`DESIGN-BRIEF.md` §7) — correct the epic's `wave` field or its `waves.json` membership to a single wave. |
| `CYCLE` | error | A dependency cycle exists among leaf tasks (the reported chain). | Re-examine every edge in the reported cycle against §6/§7 of `modeling.md`: usually one edge is either backward, or a container-level edge (§6) pulled in a leaf task that shouldn't be there. Narrow the edge to its true endpoint, or reclassify a non-functional one as `SOFT`/`ORDERING` with `blocking: false`. Never delete a genuine finding to make the count go away. |
| `BACKWARD_DEP` | error | A lower-wave/lower-sequence item depends on something scheduled later (crosses a wave backward, or a same-wave epic depends on a higher-sequence epic). | Either the edge direction/type is wrong (fix it), or the wave/epic-sequence assignment is wrong for what the dependency actually requires — flag as a finding for `bmf-plan`/`bmf-schedule` coordination rather than silently moving epics between waves yourself. |
| `FOUNDATION_ORDER` | error/warning | A capability wave is sequenced before a foundation wave, or a foundation epic sits in a non-foundation wave. | Foundation-first is non-negotiable (`DESIGN-BRIEF.md` §2) — correct wave `kind`/`sequence` or the epic's `foundation`/`wave` fields. |
| `SAME_WAVE_EPIC_DEP` | warning | Epic B depends on epic A within the same wave — valid, but serializes two epics that could otherwise run in parallel. | Re-apply the minimum-actual-dependency principle (`modeling.md` §6): is this really an epic-level coupling, or one task/story inside each? If genuinely epic-level, either accept and document the deliberate release coupling, or consider moving B to a later wave. |
| `NO_ESTIMATE` / `RESOURCE_DELAY` / `SCHEDULER` | info | Scheduling-phase diagnostics (missing duration, capacity-driven delay, deadlock). | Not blocking at the DEPENDENCY gate; note only if it signals a structural problem worth flagging to `bmf-schedule`. |

## 4. Repair loop

1. Run `--check`. If exit `0` and no unacknowledged warnings, go to §5.
2. For each `error`, apply the matching repair above; re-run `--check`.
3. For each remaining `warning`, either fix it or record an explicit justification (who
   acknowledged it, why the coupling is deliberate) — this becomes the gate's `warnings` entry.
4. Repeat until exit `0`. If an error's true fix lies outside this skill (a missing backlog item,
   a wave reassignment that only `bmf-plan`/`bmf-schedule` should make), stop repairing here —
   record it as a blocking finding and let the gate reflect `FAIL`/`CONCERNS` rather than forcing
   a workaround.
5. **Never silently accept a finding** — every error is fixed or explicitly routed elsewhere;
   every warning is fixed or acknowledged in the gate artifact (`guardrails.md` §8).

## 5. Gate

Persist under `gates/` conforming to
`{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/gate.schema.json`:

- `id`: e.g. `DEPENDENCY-GATE-01` (increment per re-evaluation).
- `gate: DEPENDENCY`, `phase: DEPENDENCIES`.
- `status: PASS` — exit `0`, zero unacknowledged warnings.
- `status: CONCERNS` — exit `0`, one or more warnings acknowledged and recorded in
  `concerns_acknowledged_by`.
- `status: FAIL` — exit `1`/`2` after the repair loop, or a repair required scope outside this
  skill and remains open.
- `blocking_findings`: the unresolved `error`-level diagnostics (empty on `PASS`/`CONCERNS`).
- `warnings`: acknowledged `warning`-level diagnostics.
- `evidence`: `EVID-...`/`DEC-...`/`UNKNOWN-...` refs the edges rest on.
- `approved_artifacts`: the `ART-DEP-...` id(s) for `04-migration/dependency-graph.json`; bump
  its lifecycle to `VALIDATED` only on `PASS`/`CONCERNS`.

On `PASS`/acknowledged `CONCERNS`, return control per `SKILL.md`'s Output block. On `FAIL`,
report exactly which diagnostics remain and what unblocks them (missing backlog item, wave
reassignment, evidence gap) so the orchestrator can route to the right upstream skill.
