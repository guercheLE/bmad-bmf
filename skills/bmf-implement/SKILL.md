---
name: bmf-implement
description: "Execute one migration wave — the migration dev loop (characterize → implement → differential test vs legacy → review → validate parity → mark done via story checklists), with epic-level parallelism bounded by bmf_max_parallel_epics. The only BMF phase that modifies target-repository source code, strictly scoped to the active wave. Use when the user requests 'execute wave', 'run the dev loop', 'implement wave N', 'start implementation', 'WE', or when bmf-orchestrator routes into the per-wave IMPLEMENT state."
---

# Wave Execution (IMPLEMENT)

## Overview

`bmf-implement` runs the migration dev loop for exactly one wave's epics/stories/tasks
(`.model/backlog.json`, scoped by `wave`). It is the sole BMF phase authorized to change source
code in the target repository — every earlier phase is read-only (`guardrails.md` §1) — and even
here the write scope is strictly the active wave's in-scope items, never anything else. Every
methodology principle from `DESIGN-BRIEF.md` §2 binds here: behavioral equivalence is the success
metric, not coverage %; one axis of change at a time; hosts trigger use cases, they never contain
them; don't blindly preserve bugs — classify every observed difference instead of guessing.

Two reference layers, loaded only when the step needs them:

- `references/dev-loop.md` — the per-task loop mechanics (claim → characterize → implement →
  differential test → review → validate parity → done), epic-level parallelism, and the
  epic→wave IMPLEMENTATION gate rollup.
- `references/patterns/*.md` — migration-shape mechanics consulted by a task inside the loop:
  `strangler-implementation.md`, `adapter-acl.md`, `worker-migration.md`,
  `webforms-migration.md`, `data-migration.md`. Each defers .NET-specific mechanics to
  `bmf-pack-dotnet`.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** `{project-root}/_bmad/config.yaml` + `config.user.yaml` (root level, then
   `bmf` section); fallback `{bmf-skills-root}/config.yaml`; defaults if both are absent:
   `bmf_output_folder={project-root}/.migration`, `bmf_max_parallel_epics=4`,
   `bmf_target_framework=net10.0`, `bmf_database_strategy=preserve`.
2. **Verify preconditions — do not open the wave without all three:**
   - `wave` arg is present (`module-help.csv` args `{wave: wave number}`) and resolves to a row
     in `.model/waves.json` (`wave.schema.json`). If missing, ask for it — never guess which wave.
   - That wave's `WAVE-<NN>-READINESS` gate (`gate.schema.json`, gate type `READINESS`, reused at
     wave scope per `{bmf-skills-root}/bmf-orchestrator/references/state-machine.md` §2.11) exists under
     `gates/` with `status: PASS` or acknowledged `CONCERNS`.
   - **Predecessor milestone is `CLOSED`** (defense in depth, not a rubber stamp): read the wave's
     `predecessor` field; if set, load that predecessor wave's `milestone` record
     (`milestone.schema.json`) and confirm `state: CLOSED`. If `predecessor` is unset, confirm
     this wave is `sequence: 0` / `kind: foundation` and the program `READINESS` gate PASSed
     instead. Any gap here → **stop, do not open the wave**, report `RECOVERY`, recommend
     `bmf-readiness:assess` (`guardrails.md` §8 — wave ordering is a program control, not a
     suggestion, even absent a functional dependency).
3. **Detect intent & route.** Default (just `{wave}`) → run the full dev loop
   (`references/dev-loop.md`) across every epic in `wave.epics`. If the user names a specific
   epic/task or a migration shape ("just the worker migration", "the WebForms cutover routing"),
   scope the same loop to that unit — never skip the loop's steps, only narrow which
   tasks it covers. `references/dev-loop.md` is always the entry point; it loads the matching
   `patterns/*.md` file per task as needed.

## Scope boundary (not read-only)

Unlike every earlier phase, this skill writes to the target repository — but only inside the
active wave's stories/tasks, under the dev loop (`guardrails.md` §1). It must never: touch a
task/epic outside `wave.epics`, "fix" unrelated code while in a file, bundle more than one axis
of change in a single task (`DESIGN-BRIEF.md` §2.4), or delete/disable a legacy path — that is
`bmf-cutover`/`bmf-retire`'s job, after shadow → switch → observe. The legacy system stays
buildable and runnable until every capability it serves is retired (`guardrails.md` §7).

## Migration dev loop

Run `references/dev-loop.md` for every task. Task claims happen via story checklist updates
(tasks are checklists inside `07-backlog/stories/STORY-*.md` — BMad convention, never separate
task files) mirrored to `.model/backlog.json`. Epic-level parallelism runs up to
`bmf_max_parallel_epics` epics concurrently (`PARALLEL_SAFE` per
`{bmf-skills-root}/bmf-orchestrator/references/delegation.md` §3); within an epic, tasks with no `depends_on`
edge between them also run concurrently. **When a behavioral difference is found, it is always
classified** — intentional / accidental-but-depended-upon / definite-bug, via the register
`bmf-characterize` built (`{bmf-skills-root}/bmf-characterize/references/strategy.md` §2) — and never silently
shipped as a changed behavior (`DESIGN-BRIEF.md` §2.6).

## Patterns

| Pattern | Consulted when a task's shape is |
| --- | --- |
| `patterns/strangler-implementation.md` | introducing/advancing routing or scheduling-ownership strangler mechanics |
| `patterns/adapter-acl.md` | introducing a translation/anti-corruption layer between legacy and modern |
| `patterns/worker-migration.md` | Windows Service → modern host workload migration |
| `patterns/webforms-migration.md` | WebForms page/capability → modern endpoint+UI migration |
| `patterns/data-migration.md` | dual-write/read-switch/reconciliation across data stores |

Every pattern implements a decision already made upstream (strangler mode by `bmf-strategy`,
adapter shape and topology by `bmf-architect`, technology by a `DECIDED` Decision Register entry
or explicit still-open option) — none of them re-decides frontend, worker technology, or database
engine (`guardrails.md` §3).

## Output — IMPLEMENTATION gate per epic, rolled up per wave

As each epic's tasks all reach `done`, evaluate an epic-scoped `EPIC-xxx-IMPLEMENTATION-*` gate;
once every epic in `wave.epics` has PASSed/acknowledged-CONCERNS, roll up one
`WAVE-NN-IMPLEMENTATION-*` gate (`gate.schema.json`) — the gate `{bmf-skills-root}/bmf-orchestrator/references/
state-machine.md` §2.12 transitions on:

- **PASS**: every task `done`, every differential result is `PASS` or an approved change
  (`DEC-CHAR-*` `DECIDED`, fix option), duplicate-execution prerequisites verified present for
  any workload now sharing ownership with legacy, no unclassified divergence remains.
- **CONCERNS**: an explicit, acknowledged gap only (e.g. a non-blocking observability item
  already scheduled later in this same wave) — record `concerns_acknowledged_by`.
- **FAIL**: a task marked `done` without a passing differential result, a shared workload missing
  its duplicate-execution prerequisite, or any unclassified/silently-shipped behavior difference.

Write, then return references only (`artifact-protocol.md` §4/§7):

- `artifacts/implementation/EPIC-xxx/TASK-xxx.md` — one per task (`ART-TASK-*` ids)
- updated checklists inside `07-backlog/stories/STORY-*.md`; `.model/backlog.json` status mirror
- `gates/EPIC-*-IMPLEMENTATION-*.md` and one `gates/WAVE-NN-IMPLEMENTATION-*.md`

```
SUMMARY: <tasks completed, epics closed, gate result>
ARTIFACTS: [ART-TASK-... refs into artifacts/implementation/]
RISKS: [unresolved divergences, if any]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... refs, if any]
GATE: IMPLEMENTATION <PASS|CONCERNS|FAIL>  (per epic, then wave rollup)
```

On `PASS`/acknowledged `CONCERNS`, control returns to `bmf-orchestrator`, which routes to
`bmf-validate` for this wave. `FAIL` blocks the transition (`guardrails.md` §8); `RECOVERY`
typically `delegate`s back to `bmf-implement` for the specific failing task, never a whole-wave
redo (`{bmf-skills-root}/bmf-orchestrator/references/state-machine.md` §2.12).
