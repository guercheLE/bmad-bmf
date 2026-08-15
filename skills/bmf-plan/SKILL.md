---
name: bmf-plan
description: Generate the migration backlog — epics (business capabilities or genuine foundation enablers, Wave-0 first), stories (per-capability DISCOVER..RETIRE lifecycle with Given/When/Then acceptance criteria and DoR/DoD), and tasks (checklists inside story files, mirrored to .model/backlog.json) — plus Spikes and Enablers, from the capability map and Migration Boundaries. Use when the user requests a 'migration backlog', 'epics', 'stories', 'backlog generation', 'spikes and enablers', 'definition of ready', 'definition of done', or the orchestrator routes to the PLAN state after BOUNDARIES completes.
---

# BMF Plan (Migration Backlog)

## Overview

`bmf-plan` turns the capability map (`02-capabilities/`) and Migration Boundaries
(`04-migration/boundaries.json`) from `bmf-strategy` into the executable backlog:
**Program → Wave → Epic → Story → Task**, plus first-class **Spike**, **Enabler**, **Decision**,
and **Unknown/Assumption** items (`DESIGN-BRIEF.md` §6). It never assigns wave numbers or dates
— that is `bmf-schedule`'s deterministic job; `bmf-plan` only flags which epics are Wave-0
foundation candidates (`foundation: true`). Generation is **progressive**: epics are generated
and validated before any story is generated, and each epic's stories are validated before its
tasks are trusted (`references/validation.md`) — never all levels in one pass.

Three reference files, normally run in sequence:

1. **Epics** (`references/epics.md`) — epics as business capabilities or genuine foundation
   enablers (never a technical-shape unit like "convert all .csproj"); Wave-0 foundation
   clustering; epic clustering from the capability map + observed dependency evidence.
2. **Stories** (`references/stories.md`) — the per-capability lifecycle template
   (DISCOVER→CHARACTERIZE→ISOLATE→IMPLEMENT→VERIFY→SHADOW→SWITCH→OBSERVE→RETIRE, not every
   capability needs every stage), Spikes for unknowns, explicit Enablers, Given/When/Then
   acceptance criteria, migration DoR/DoD checklists, and the task-checklist-inside-story
   convention.
3. **Validation** (`references/validation.md`) — the per-level validation loop, delegation to
   per-epic story/task generation subagents, task extraction into `.model/backlog.json`, and the
   BACKLOG gate.

Strictly **read-only** on the target repository (`guardrails.md` §1): this skill and every
subagent it delegates to may only write under `{bmf_output_folder}`. It does not re-read the
repository — it consumes only artifacts already produced by `bmf-strategy`/`bmf-architect`.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml` (root level,
   then `bmf` section); fallback `{bmf-skills-root}/config.yaml`. Defaults if missing:
   `bmf_output_folder={project-root}/.migration`, `bmf_wave_milestones=mandatory`,
   `bmf_max_parallel_epics=4`.
2. **Verify entry gate.** Confirm `{bmf_output_folder}/gates/` holds a `BOUNDARY` gate artifact
   with `status: PASS` or acknowledged `CONCERNS`, and that `02-capabilities/capabilities.json` +
   `04-migration/boundaries.json` resolve in the registry. If either is missing, do not proceed —
   report `RECOVERY` naming the missing precondition and recommend `bmf-strategy:strategize`
   (BOUNDARIES step).
3. **Detect intent and route** (from args/keywords):
   - no args / "plan" / "backlog" / "generate backlog" → full progressive run: load
     `references/epics.md`, then (per validated epic) `references/stories.md`, orchestrated by
     `references/validation.md`, which also writes the BACKLOG gate.
   - `--epics-only` / "epics", "epic list" → load only `references/epics.md`.
   - `--stories EPIC-xxx` / "stories for EPIC-...", "generate stories" → load only
     `references/stories.md`, scoped to the named epic(s); requires that epic already validated
     (re-verify against `.model/backlog.json` before writing).
   - `--validate` / "validate backlog", "backlog gate" → load only `references/validation.md`
     against the existing `07-backlog/` + `.model/backlog.json`.

## Binding principles (apply in every step)

- **Epics are business capabilities or genuine foundations — never a technical-shape unit.**
  "Convert all `.csproj` to SDK-style" is not an epic; "Stand up Testcontainers + CI harness
  before any capability migrates" is (`DESIGN-BRIEF.md` §6).
- **Foundation first, always** (`DESIGN-BRIEF.md` §2): Wave-0 foundation epics — test
  infrastructure, Testcontainers, observability, CI/CD, strangler routing, idempotency,
  correlation IDs, auth foundation — are flagged `foundation: true`; `bmf-plan` never schedules
  waves itself, but every business-capability epic that needs a foundation enabler must
  `depends_on` it so `bmf-dependencies`/`bmf-schedule` can enforce the ordering.
- **Tasks are checklists inside the story file** — BMad convention, never per-task files.
  Task-level granularity (duration, resources, `depends_on`) is mirrored into
  `.model/backlog.json` per `backlog-item.schema.json` because the scheduler needs it there.
- **Decisions that belong to humans never get decided here.** A story that needs an unresolved
  `DEC-...` proceeds only if the backlog does not depend on it; otherwise it stays blocked and
  the decision is referenced, not resolved (`guardrails.md` §3).
- Uncertainty becomes a **Spike**, never a forced assumption; a high-severity `UNKNOWN-...`
  blocks its dependents until the Spike resolves (`epistemics.md` §4).
- Every epic/story/task cites the `EVID-.../CAP-.../BND-...` refs it descends from
  (`epistemics.md` §3); every finding is labeled FACT/INFERENCE/RECOMMENDATION with CONFIDENCE.
- Delegation is hierarchical, bounded by a context manifest (`artifact-protocol.md` §5), and only
  to subagent roles the reference files explicitly authorize; per-epic story generation is
  `PARALLEL_SAFE` once epics are validated, synthesis/registration is `SEQUENTIAL`
  (`guardrails.md` §5).
- IDs (`EPIC-...`, `STORY-...`, `TASK-...`, `SPIKE-...`, `ENABLER-...`) are allocated centrally
  by the registry; agents propose, the registry assigns (`artifact-protocol.md` §1).

## Output

`07-backlog/program.md`, `07-backlog/epics/EPIC-xxx.md` (one per epic), `07-backlog/stories/
STORY-xxx.yyy.md` (one per story, tasks as an in-file checklist), `.model/backlog.json`
(machine mirror of every epic/story/task/spike/enabler per `backlog-item.schema.json`), and one
`BACKLOG` gate record in `gates/`. Return artifact references and the structured findings block
(`artifact-protocol.md` §4) — never content dumps:

```
SUMMARY: <epic count, foundation vs business split, story/spike/enabler counts, gate result>
ARTIFACTS: [ART-EPIC-... / ART-STORY-... refs into 07-backlog/]
EVIDENCE: [EVID-... refs]
RISKS: [boundaries with unresolved high-risk prerequisites, if any]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... / DEC-... refs blocking dependents, if any]
GATE: BACKLOG <PASS|CONCERNS|FAIL>
```

On `PASS`/acknowledged `CONCERNS`, control returns to `bmf-orchestrator`, which routes to
`bmf-dependencies`. `FAIL` blocks the transition (`guardrails.md` §8).
