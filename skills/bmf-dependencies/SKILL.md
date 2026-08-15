---
name: bmf-dependencies
description: Builds and validates the typed dependency DAG across waves, epics, stories, and tasks from an approved migration backlog, running the deterministic bmf-schedule.mjs validator until clean and persisting the DEPENDENCY gate. Use when the user requests 'dependency graph', 'dependency DAG', 'model dependencies', 'dependency modeling', a 'DEPENDENCY gate', or the orchestrator routes into the DEPENDENCIES state.
---

# BMF Dependency Modeling

## Overview

`bmf-dependencies` owns the **DEPENDENCIES** state (`DESIGN-BRIEF.md` §4:
`... PLAN → DEPENDENCIES → SCHEDULE ...`). It turns the approved backlog (`07-backlog/`,
`.model/backlog.json`) into a typed dependency DAG and proves the DAG is structurally sound
before `bmf-schedule` computes dates from it. Two sequential steps:

1. **Modeling** — elicit typed dependency edges (`dependency.schema.json`) between backlog
   items, each with evidence and a blocking/non-blocking classification. Never inferred from
   file/folder naming alone (`guardrails.md` §4).
2. **Validation** — run the deterministic validator (`bmf-schedule.mjs --check`) and repair-loop
   until it reports zero errors, or the remaining errors are demonstrably out of this skill's
   scope (e.g. a missing backlog item that belongs to `bmf-plan`).

Strictly **read-only** on the target repository (`guardrails.md` §1): this skill and every
subagent it delegates to consume only artifacts already produced by `bmf-plan`/`bmf-strategy`/
`bmf-architect` — never the repository. The only writable location is `{bmf_output_folder}/…`
plus the BMF module's own `tools/bmf-schedule.mjs`, which is read-only tooling, not target code.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml` (root level,
   then `bmf` section); fall back to `{bmf-skills-root}/config.yaml`. Defaults if missing:
   `bmf_output_folder = {project-root}/.migration`, `bmf_wave_milestones = mandatory`,
   `bmf_max_parallel_epics = 4`.
2. **Verify entry gate.** `BACKLOG` gate must exist under `gates/` with `status: PASS` or an
   acknowledged `CONCERNS`, and `.model/backlog.json` must resolve in the registry. If either is
   missing, do not proceed — report `RECOVERY` naming the gap and recommend `bmf-plan:plan`.
3. **Detect intent and route** (args/keywords, or default flow when invoked plainly):
   - No `DEPENDENCY` gate artifact yet, or keywords "model", "dependencies", "DAG" → run
     Modeling then Validation in sequence (default).
   - `DEPENDENCY` gate exists but is `FAIL`, or keywords "revalidate", "recheck", "repair" →
     skip straight to Validation against the existing `.model/dependencies.json`.
   - `DEPENDENCY` gate is `PASS`/acknowledged `CONCERNS` and no override keyword → treat as a
     re-run request; confirm before recomputing rather than silently overwriting a committed DAG.
4. **Route to references, loaded only for the step that runs:**
   - Modeling → `./references/modeling.md`.
   - Validation → `./references/validation.md`.

## Binding principles (apply throughout)

- **Evidence or it doesn't ship** (`guardrails.md` §4, `epistemics.md` §3): every edge's
  `reason` cites `EVID-...`/`DEC-...`/`UNKNOWN-...` refs. An edge without cited evidence is
  invalid and must be rejected.
- Every finding is labeled FACT/INFERENCE/RECOMMENDATION with CONFIDENCE (`epistemics.md` §1):
  a dependency edge is almost always an INFERENCE from observed coupling — never presented as
  FACT unless the backlog item itself states the prerequisite explicitly.
- **Deterministic tools own correctness** (`epistemics.md` §6): cycle detection, forward-only
  wave/epic ordering, and container expansion are computed by `bmf-schedule.mjs`, never eyeballed
  by the LLM. The LLM supplies edges and meaning; the validator supplies proof.
- Delegation is hierarchical and bounded by a context manifest (`artifact-protocol.md` §5) —
  `required`/`optional`/`excluded` artifact refs, never the whole backlog, never the whole
  repository. Per-epic edge elicitation is `PARALLEL_SAFE`; the merge into one edge list before
  validation is `SEQUENTIAL` (`guardrails.md` §5).
- **Never silently accept a validator finding.** Every error is repaired or the repair is
  demonstrably outside this skill's scope (routed back to `bmf-plan`/`bmf-strategy` as a
  finding); every warning is either fixed or explicitly acknowledged in the gate artifact.
- IDs and sequence numbers are allocated centrally by the registry (`artifact-protocol.md` §1);
  this skill proposes, the registry assigns.
- Decisions that belong to humans stay unmade here: a dependency that only exists because a
  `DEC-...` is undecided is modeled as a `DECISION` edge, never resolved by guessing an answer
  (`guardrails.md` §3).

## Output

Each delegated modeling task returns the `artifact-protocol.md` §4 structured block — references
only, never content dumps. The skill's own completion returns:

```
SUMMARY: <edge count by type, validator pass/fail, repair iterations, gate result>
ARTIFACTS: [ART-DEP-... ref into 04-migration/dependency-graph.json]
EVIDENCE: [EVID-... refs backing the edges]
RISKS: [BACKWARD_DEP / CYCLE findings that required wave or backlog changes, if any]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... / DEC-... refs still blocking edges]
GATE: DEPENDENCY <PASS|CONCERNS|FAIL>
```

On `PASS`/acknowledged `CONCERNS`, control returns to `bmf-orchestrator`, which routes to
`bmf-schedule`. `FAIL` blocks the transition (`guardrails.md` §8) — report which validator
errors remain and what unblocks them.
