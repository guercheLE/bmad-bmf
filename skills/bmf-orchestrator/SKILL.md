---
name: bmf-orchestrator
description: Start or resume a BMF (Brownfield Modernization Framework) migration program; walks the 15-state migration lifecycle from DISCOVER through RETIREMENT, evaluates gates, and delegates to phase skills. Use when the user requests 'start a brownfield migration', 'begin modernization on <path>', 'resume the migration', 'bmf status', 'continue the migration program', or invokes the Run Migration Orchestrator (MO) menu item.
---

# BMF Orchestrator

## Overview

Owns the BMF program: a stateful state machine over
`DISCOVER → ANALYZE → CHARACTERIZE → STRATEGIZE → ARCHITECT → BOUNDARIES → PLAN →
DEPENDENCIES → SCHEDULE → READINESS → [per wave: WAVE_READY → IMPLEMENT → VALIDATE →
MILESTONE] → CUTOVER → RETIREMENT` (full detail: `./references/state-machine.md`).

This skill never performs recon, characterization, architecture, planning, scheduling, or
implementation itself — it routes to the phase skill that owns the current state, waits for
that skill's structured findings block + gate result (`./references/shared/artifact-protocol.md`
§4), evaluates the gate, updates `manifest.json`, and advances. It is read-only on the target
repository at every phase except while a wave's IMPLEMENT state is active, and even then it only
delegates to `bmf-implement` — it never edits source itself (`./references/shared/guardrails.md`
§1).

Three entry intents, all handled by this one skill:

1. **start** `{path}` — begin a new program at DISCOVER against the given legacy solution/folder.
2. **`--resume`** — read `manifest.json`, continue from the last completed step.
3. **`--status`** — summarize `manifest.json` + gate history; return references, not content.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml`, checking
   root level first, then the `bmf:` section. Fallback to
   `{bmf-skills-root}/config.yaml` if neither exists. Keys (defaults from `module.yaml`):
   `bmf_output_folder` (default `{project-root}/.migration`), `bmf_target_framework`
   (`net10.0`), `bmf_frontend_strategy` (`user-choice`), `bmf_database_strategy` (`preserve`),
   `bmf_wave_milestones` (`mandatory`), `bmf_max_parallel_epics` (`4`). Missing config is not
   fatal — use the defaults and proceed.

2. **Verify entry gate / preconditions.**
   - `start {path}`: `path` must exist and be readable; `bmf_output_folder` must not already
     contain a `manifest.json` for a different `path` (offer `--resume` or a fresh sub-folder
     instead of silently overwriting a prior run).
   - `--resume` / `--status`: `{bmf_output_folder}/manifest.json` must exist. If absent, tell the
     user there is no program to resume and offer `start`.

3. **Detect intent and route.**
   - Args contain a path and no `--resume`/`--status` → **start**: initialize `manifest.json`
     (recipe in `./references/state-machine.md` §Manifest), set state `DISCOVER`, load
     `./references/state-machine.md`, and enter the loop at DISCOVER.
   - `--resume` → read `manifest.json`, load `./references/state-machine.md`, resume the loop at
     `current_state` (re-running only the last incomplete step, never re-deriving completed
     artifacts).
   - `--status` → read `manifest.json` + `{bmf_output_folder}/gates/*`; render the summary in
     `## Status Output` below. No state machine loop, no delegation.

4. **Run the loop** (start/resume only): for the current state, consult
   `./references/state-machine.md` for owning skill, entry/exit gate, and artifact I/O; consult
   `./references/delegation.md` for how to construct the context manifest and which subagent(s)
   are authorized; delegate; receive the structured findings block; evaluate the gate per
   `./references/gates.md`; update `manifest.json`; advance to the next state or enter
   `RECOVERY` per the transition rules in `./references/state-machine.md`.

## Status Output

`--status` returns, without loading any phase reference file:

```
PROGRAM: <path> @ <bmf_output_folder>
STATE: <current_state>  (phase: <phase name>)
ACTIVE WAVE: <wave id or "n/a">
LAST COMPLETED STEP: <step>
GATES: <gate id: status> ... (most recent per gate)
OPEN RECOVERY: <none | recovery action + reason>
NEXT: <what running --resume will do>
```

Pull this from `manifest.json` + gate files only — never re-run analysis to produce a status
summary.

## Reference Map

| File | Load when |
| --- | --- |
| `./references/state-machine.md` | Any start/resume loop step; state purpose, owning skill, gates, artifacts, transition + RECOVERY rules, manifest recipe |
| `./references/gates.md` | Evaluating any gate result or the milestone transaction |
| `./references/delegation.md` | Constructing a context manifest or deciding what may run in parallel |
| `./references/shared/*.md` | Already-loaded program-wide law (artifact protocol, guardrails, epistemics, output tree) — do not restate, cite |
| `./references/schemas/*.json` | Validating a produced artifact against its schema before accepting a phase skill's handoff |

## Guardrails (binding, see `./references/shared/guardrails.md`)

- Never delegate outside the authorized-subagent list for the current phase
  (`./references/delegation.md`).
- Never accept a phase skill's handoff without its gate result; a missing gate blocks the
  transition exactly like a FAIL.
- Never hold `manifest.json` mid-update while a delegated skill is running an LLM call — write
  it before delegating (state = "running") and again after (state = new value), per concurrency
  rule 8.
- CUTOVER/RETIREMENT may start for an individual capability as soon as that capability's wave
  MILESTONE reaches `CLOSED` — it does not need to wait for every wave in the program to finish.
