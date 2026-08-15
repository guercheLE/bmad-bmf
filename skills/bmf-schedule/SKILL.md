---
name: bmf-schedule
description: Deterministically assign migration waves, compute critical path, and generate Mermaid Gantt charts and capability burn-up for a BMF brownfield modernization program. Two steps — (1) LLM designs wave grouping and milestone definitions from the validated dependency DAG, (2) the deterministic tool tools/bmf-schedule.mjs computes all dates, slack, and the critical path; the LLM never invents a date. Use when the user requests "schedule the waves", "wave plan", "Gantt chart", "critical path", "burn-up", "scenario schedule" (conservative/balanced/accelerated), or the orchestrator routes to the SCHEDULE state.
---

# BMF Wave Scheduling & Gantt

## Overview

`bmf-schedule` owns the **SCHEDULE** state (`DESIGN-BRIEF.md` §4/§7), the last planning step
before `bmf-readiness`. It runs in two strictly separated steps:

1. **Wave design** (`./references/waves.md`) — the LLM groups validated epics into sequential
   waves separated by mandatory milestone barriers: foundation waves first, epics atomic to one
   wave, batches capped at `bmf_max_parallel_epics`, entry/exit criteria per
   `wave.schema.json`, and a milestone definition per `milestone.schema.json` for each wave.
   Produces `.model/waves.json` (the tool's input) and human `08-planning/waves/wave-NN.md`.
2. **Deterministic scheduling** (`./references/scheduling.md`) — gather team capacity and build
   conservative/balanced/accelerated capacity scenarios, run
   `tools/bmf-schedule.mjs` against `.model/`, interpret `schedule.json` + diagnostics, iterate
   wave assignment when the tool reports errors, and publish the chosen schedule's Gantt (.mmd)
   and burn-up to `08-planning`.

**Division of labor is binding** (`DESIGN-BRIEF.md` §7): the LLM supplies wave grouping,
capacity assumptions, and scenario framing. `tools/bmf-schedule.mjs` alone computes wave
start/finish dates, slack, the critical path, and the Gantt/burn-up outputs. **The LLM never
invents, edits, or hand-patches a date, `schedule.json`, or a `.mmd` file** — every schedule
number traces to a tool run.

Strictly **read-only** on the target repository (`guardrails.md` §1) — this skill and every
subagent it delegates to write only under `{bmf_output_folder}`; it consumes only artifacts
already produced by `bmf-dependencies`, never the repository.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config**: `{project-root}/_bmad/config.yaml` + `config.user.yaml` (root level, then
   `bmf` section); fallback `{bmf-skills-root}/config.yaml`. Defaults if missing:
   `bmf_output_folder={project-root}/.migration`, `bmf_wave_milestones=mandatory`,
   `bmf_max_parallel_epics=4`.
2. **Verify entry gate and preconditions**: read `{bmf_output_folder}/gates/` and
   `{bmf_output_folder}/manifest.json`. The **DEPENDENCY** gate must be `PASS` or acknowledged
   `CONCERNS`, and `.model/dependencies.json` + `.model/backlog.json` must resolve in the
   registry. If either is missing, do not proceed — report `RECOVERY` naming the missing
   precondition and recommend `bmf-dependencies:model`.
3. **Detect intent and route** (args per `module-help.csv` row `bmf-schedule`:
   `{--scenario: conservative|balanced|accelerated}`):
   - No `.model/waves.json` yet, or keywords mention "wave plan"/"wave design"/"milestones" →
     start at wave design, `./references/waves.md`.
   - `.model/waves.json` already exists (resumed run) and no `08-planning/schedule.json` yet, or
     `--scenario` was passed, or keywords mention "run the schedule"/"Gantt"/"critical
     path"/"burn-up" → skip to deterministic scheduling, `./references/scheduling.md`.
   - Both already produced and no override keyword → treat as a re-run request; confirm whether
     to redesign waves or just re-run the tool against unchanged waves (e.g. a capacity change)
     before doing either.
   - Check `manifest.json`'s last-completed step before re-deriving anything already recorded in
     the registry — both steps are independently resumable.

## Binding principles

- **Waves are strictly sequential** with mandatory milestone barriers:
  `finish(milestone of W_n) ≤ start(W_n+1)`. An epic is atomic to exactly one wave. Forward-only
  dependency invariant (`DESIGN-BRIEF.md` §7) is enforced by `bmf-dependencies` upstream and
  re-validated by the tool — never repaired silently, only rejected.
- Foundation-first (`DESIGN-BRIEF.md` §2): shared/enterprise Enablers occupy Wave 0 (and any
  further foundation waves) before any business-capability epic. The tool's `FOUNDATION_ORDER`
  diagnostic enforces this at grouping time.
- Wave grouping is **INFERENCE**, labeled and evidenced (`epistemics.md` §1) — it rests on facts
  already produced upstream (dependency DAG, capability criticality, boundary risk scores), never
  invented from epic names.
- Team capacity and scenario assumptions are **gathered, never fabricated**: if no
  `08-planning/team-capacity.yaml` and no user-supplied numbers exist, run
  `unlimited-capacity` mode only and record an `UNKNOWN-...` for capacity-constrained planning
  (`epistemics.md` §4) — do not invent role counts.
- Delegation, if used to parallelize per-wave criteria drafting, is bounded by a context manifest
  (`artifact-protocol.md` §5) scoped to the relevant epics/boundaries only — never the whole
  backlog or dependency graph. Independent per-wave criteria drafting is `PARALLEL_SAFE`;
  the scheduler run itself is `SEQUENTIAL` (one deterministic tool invocation per scenario).

## Output

Write, then return references only (`artifact-protocol.md` §4, never content dumps):

- `.model/waves.json`, `08-planning/waves/wave-NN.md` — one per wave, entry/exit criteria,
  milestone definition (`wave.schema.json`, `milestone.schema.json`).
- `08-planning/team-capacity.yaml`, `08-planning/constraints.yaml`,
  `08-planning/scenarios/{conservative,balanced,accelerated}.yaml`.
- `08-planning/schedule.json`, `.model/schedule.json` (mirror) — the selected scenario's
  deterministic tool output (`schedule.schema.json`).
- `08-planning/gantt/executive.mmd`, `08-planning/gantt/engineering.mmd`,
  `08-planning/gantt/burnup.md`.
- `gates/SCHEDULE-*.json` — the gate artifact (`gate.schema.json`).

Return format:

```
SUMMARY: <wave count, epic distribution, scenario chosen, total duration, gate result>
FACTS: [dependency-level / risk / criticality facts the wave grouping rests on]
ARTIFACTS: [ART-... refs into 08-planning/ and .model/]
RISKS: [waves carrying critical-risk epics, or unresolved capacity UNKNOWNs]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... refs, e.g. missing team capacity]
GATE: SCHEDULE <PASS|CONCERNS|FAIL>
```

On `PASS`/acknowledged `CONCERNS`, control returns to `bmf-orchestrator`, which routes to
`bmf-readiness`. `FAIL` blocks the transition (`guardrails.md` §8) — see `./references/
scheduling.md` §5 for the iteration loop before a run is declared `FAIL`.
