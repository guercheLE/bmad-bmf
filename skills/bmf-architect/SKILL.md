---
name: bmf-architect
description: Produce target and transitional architecture options (frontend, worker/scheduler mechanism, database, coexistence topology) plus ADRs and Decision Register entries for a brownfield modernization program, never prescribing human-owned technology choices. Use when the user requests 'target architecture', 'transitional architecture', 'architecture options', 'ADR', 'decision register', 'strangler adapter design', or the orchestrator routes to the ARCHITECT state after STRATEGIZE completes.
---

# BMF Architect

## Overview

ARCHITECT is the planning-phase skill that turns the capability map and migration boundaries
(from `bmf-strategy`) into a **target architecture** and the **transitional architecture** that
gets the program there incrementally. It never picks a frontend framework, a single
worker/scheduler technology, or a database engine — it produces **evaluated options** and files
**Decision Register** entries so humans (or an explicit architectural sign-off) decide. It writes
ADRs for the architectural choices BMF *is* authorized to make (patterns, adapter shapes,
coexistence topology) and closes the phase with the ARCHITECTURE gate.

Three sub-steps, each with its own reference file, normally run in sequence:

1. **Options** (`references/options.md`) — frontend/worker-scheduler/database candidate options,
   evidence-based, never a forced answer.
2. **ADR & Decision Register** (`references/adr.md`) — ADR format, when one is required, and the
   options → recommendation → `*_DECISION_REQUIRED` → blocks-dependents workflow.
3. **Transitional architecture** (`references/transitional.md`) — migration boundary adapters,
   legacy/modern coexistence topology, one-axis-of-change sequencing, and the ARCHITECTURE gate.

Strictly **read-only** on the target repository (`guardrails.md` §1): this skill and every
subagent it delegates to may only write under `{bmf_output_folder}`.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml` (root level,
   then `bmf` section); fallback `{bmf-skills-root}/config.yaml`. Defaults if missing:
   `bmf_output_folder={project-root}/.migration`, `bmf_frontend_strategy=user-choice`,
   `bmf_database_strategy=preserve`, `bmf_target_framework=net10.0`.
2. **Verify entry gate.** Confirm `{bmf_output_folder}/gates/` holds STRATEGY and BOUNDARY gate
   artifacts with `status: PASS` or `CONCERNS`, and that `02-capabilities/capability-map.md` +
   `04-migration/boundaries.json` exist and resolve in the registry. If any is missing, do not
   proceed — report `RECOVERY` with the missing precondition and recommend running
   `bmf-strategy:strategize` first.
3. **Detect intent and route** (from args/keywords):
   - no args / `architect` / "full" → run all three steps in order: load
     `references/options.md`, then `references/adr.md`, then `references/transitional.md`
     (the last writes the ARCHITECTURE gate).
   - `--options-only` / "options", "frontend options", "worker options", "database options" →
     load only `references/options.md`.
   - `--decisions` / "ADR", "decision register", "record decision" → load only
     `references/adr.md`.
   - `--transitional` / "transitional architecture", "coexistence", "strangler adapter" → load
     only `references/transitional.md` (assumes options/decisions already exist; re-verify before
     writing the gate).

## Binding principles (apply in every step)

- **Hosts trigger use cases; they never contain them.** Every option, ADR, and adapter design
  treats HTTP endpoints, queue consumers, and scheduler entry points as thin adapters calling
  into application-layer use cases — never as the place business logic lives.
- **VSA inside the existing Clean Architecture — don't force pure VSA.** Target slices are
  organized at the **application boundary**: one vertical slice per capability (request →
  handler → response), each slice calling shared `Domain` and `Infrastructure` layers that stay
  centralized. Do not propose collapsing Domain/Infrastructure into per-feature folders.
- **Never prescribe** frontend technology, a single scheduler/worker technology, or a database
  engine (`guardrails.md` §3). `bmf_frontend_strategy` and `bmf_database_strategy` route to
  options + Decision Register, never to a chosen answer.
- Every recommendation cites evidence (`EVID-...` refs, `epistemics.md`); every finding is
  labeled FACT/INFERENCE/RECOMMENDATION with CONFIDENCE.
- Delegate only to the subagent roles this skill's reference files explicitly authorize
  (`guardrails.md` §5); no recursive spawning; independent analyses run `PARALLEL_SAFE`,
  synthesis is `SEQUENTIAL`.

## Output

`03-target/{principles.md,options.md,selected-decisions.md,architecture.md}`,
`artifacts/architecture/*` (canonical ADR + option artifacts, registered), `decisions/DEC-*.md`,
and one ARCHITECTURE gate record in `gates/`. Return artifact references and the structured
findings block (`artifact-protocol.md` §4) — never content dumps. `.model/` has no dedicated
architecture mirror; decisions that resolve are what `bmf-dependencies` and `bmf-plan` consume,
via `decisions/` and `03-target/selected-decisions.md`.
