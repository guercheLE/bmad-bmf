---
name: bmf-setup
description: Installs or updates BMF (Brownfield Modernization Framework) module configuration and help-menu entries in a project. Use when the user requests to 'install bmf module', 'configure BMF', 'setup BMF', 'reconfigure brownfield modernization framework', or runs this skill's menu action (SF) directly.
---

# BMF Module Setup

## Overview

Installs and configures the BMF module into a target project. Module identity, the six BMF
config prompts, and defaults come from `skills/module.yaml` in the BMF source repository (code:
`bmf`); menu registration rows come from `skills/module-help.csv`. This skill:

1. Walks the config prompts (or accepts headless/inline values) and writes them into
   `{project-root}/_bmad/config.yaml` under a `bmf` section (create or merge — never a fork of
   the shared file).
2. Writes personal/user-scoped values into `{project-root}/_bmad/config.user.yaml`, which other
   BMF skills prefer over `config.yaml` when both define the same key.
3. Registers BMF's menu-help rows into `{project-root}/_bmad/module-help.csv`.
4. On first setup only, scaffolds the empty BMF output-tree skeleton (per
   `{bmf-skills-root}/bmf-orchestrator/references/shared/output-tree.md`) under the
   configured `bmf_output_folder` — directories and empty placeholder files only; no phase
   content, no gates, no manifest state beyond a fresh `manifest.json`.

This skill only ever writes inside `{project-root}/_bmad/` and the configured
`bmf_output_folder` skeleton. It never touches target source code — the read-only guardrail
(`guardrails.md` §1) applies to every other BMF skill, not to this one, but this one's writes
are still strictly config- and scaffold-only.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Resolve the module manifest.** Locate `module.yaml` and `module-help.csv` by checking, in
   order: (a) `{bmf-skills-root}/module.yaml` / `module-help.csv` (module root, if a
   prior partial install placed them there), (b) `<this-skill-dir>/../module.yaml` /
   `../module-help.csv` (sibling location when running from the BMF source repo), (c) the
   inlined defaults in **Config Prompts** and **Help Rows** below, which mirror the source files
   exactly and are always authoritative if neither file is found. Prefer whichever source is
   actually found; never fail setup for their absence.
2. **Check existing state** (no phase gate applies — this skill runs `anytime`, precondition-free
   per `module-help.csv`). Read `{project-root}/_bmad/config.yaml` if present: a `bmf:` section
   already existing means this is an **update**; absent means a **fresh install**. Also check
   `{bmf-skills-root}/config.yaml` (legacy per-module path) — if present, its values seed
   defaults (see Default Priority) and it is deleted after a successful merge, same for
   `{bmf-skills-root}/module-help.csv`.
3. **Detect intent and route.** Args: `-H`/`--headless` (use defaults for anything not given
   inline) and free-text inline values (e.g. "target framework net8.0, max parallel epics 6").
   If either is present, skip interactive prompting and go straight to **Write Files**, still
   showing the full confirmation summary at the end. Otherwise, run **Collect Configuration**
   interactively.

## Config Prompts

**Default priority** (highest wins): existing `_bmad/config.yaml` `bmf` values > legacy
`_bmad/bmf/config.yaml` values > defaults below. Show defaults in brackets; present all prompts
together so the user can answer once, changing only what they want.

**Core** (ask only if `{project-root}/_bmad/config.yaml` has no root-level core keys yet — these
are shared across all BMad modules, not BMF-specific): `user_name` (default `BMad`),
`communication_language` + `document_output_language` as one question (default `English`, same
answer for both), `output_folder` (default `{project-root}/_bmad-output`). `user_name` and
`communication_language` are written **only** to `config.user.yaml`; the rest go to root of
`config.yaml`.

**BMF module** (from `module.yaml`; `result` templates below convert a bare answer into its
stored form — skip the template if the answer already contains the literal `{project-root}`
token):

| Key | Prompt | Default | Result template |
|---|---|---|---|
| `bmf_output_folder` | Where should BMF write migration artifacts (registry, backlog, schedule, reports)? | `{project-root}/.migration` | `{project-root}/{value}` |
| `bmf_target_framework` | Default modernization target framework/runtime (e.g. net10.0)? Technology Packs may refine this. | `net10.0` | `{value}` |
| `bmf_frontend_strategy` | Frontend strategy: `user-choice` (BMF presents evaluated options and records a Decision Register entry; humans decide) or a pre-decided framework name? | `user-choice` | `{value}` |
| `bmf_database_strategy` | Database strategy during migration: `preserve` (keep engine/schema, validate behavior) or `modernize` (evaluate targets as Decision Register options)? | `preserve` | `{value}` |
| `bmf_wave_milestones` | Wave milestones: `mandatory` (waves sequential, each ends in a milestone gate — recommended) or `advisory`? | `mandatory` | `{value}` |
| `bmf_max_parallel_epics` | Maximum epics executed in parallel within a wave (resource guardrail for the scheduler)? | `4` | `{value}` |

None of these six are `user_setting` — all are shared, project-wide values written to
`config.yaml`'s `bmf` section. Team capacity and risk tolerance are captured later, during
`bmf-schedule`, not here (per DESIGN-BRIEF §14) — do not prompt for them.

## Write Files

Apply the **anti-zombie pattern**: remove any existing entries for this module before writing
fresh ones, so stale keys/rows never persist across re-runs.

1. **`{project-root}/_bmad/config.yaml`**: read existing YAML (empty map if absent). If a legacy
   top-level `core:` block exists, hoist its keys to root. Write/overwrite core keys at root
   (only if this is a fresh core setup). Delete any existing `bmf:` section, then write a fresh
   one: module metadata (`name`, `description`, `version: module_version`) followed by the six
   `bmf_*` keys (after applying result templates). Never write `user_name` or
   `communication_language` here.
2. **`{project-root}/_bmad/config.user.yaml`**: merge in `user_name` and
   `communication_language` if this is a fresh core setup. BMF has no per-variable
   `user_setting: true` keys today, so no `bmf_*` values land here by default — but if the user
   later hand-edits a `bmf` override into this file, every other BMF skill's "load config" step
   already prefers it over `config.yaml`.
3. **`{project-root}/_bmad/module-help.csv`**: read existing CSV (create with the source header
   row if absent). Remove every row whose `module` column equals
   `BMF Brownfield Modernization Framework`, then append the fresh rows from the resolved
   `module-help.csv` (all rows, including the `_meta` row).
4. **Legacy cleanup**: if `{bmf-skills-root}/config.yaml` or
   `{bmf-skills-root}/module-help.csv` were read as legacy fallback in step On-Activation
   #2, delete them now that their values are merged. Never touch other modules' `_bmad/<code>/`
   directories.

All three writes are plain file rewrites (this is config, not a canonical BMF artifact — the
registry/versioning/lock rules in `artifact-protocol.md` apply to `.migration/` content, not to
`_bmad/` setup files).

## Output Tree Skeleton (first setup only)

Skip this section entirely on an **update** (a prior `manifest.json` already exists at
`{bmf_output_folder}/manifest.json` — never overwrite it; canonical run state is immutable
here). On a fresh install, resolve `{bmf_output_folder}` and create, empty:

- `manifest.json` — `{"schema_version":1,"current_phase":null,"current_state":null,"active_wave":null,"gate_history":[],"last_completed_step":null,"created_at":"<ISO-8601 now>","updated_at":"<ISO-8601 now>"}`
- `registry/index.json` → `{}`, `registry/sequences.json` → `{}`, `registry/locks/` (empty dir)
- `artifacts/{recon,architecture,planning,implementation}/` (empty dirs)
- `01-current-state/`, `02-capabilities/`, `03-target/`, `04-migration/` (empty dirs)
- `07-backlog/epics/`, `07-backlog/stories/` (empty dirs)
- `08-planning/scenarios/`, `08-planning/waves/`, `08-planning/gantt/` (empty dirs)
- `decisions/`, `unknowns/`, `gates/`, `reports/` (empty dirs)
- `.model/{system,capabilities,dependencies,backlog,waves,schedule}.json` → `{}` each

Directory numbering (01/02/03/04/07/08) is stable API — never renumber. All content beyond this
empty skeleton is produced by later phase skills (`bmf-recon` onward), never by this skill.

## Confirm

Report what was written: core keys set (fresh vs already-present), the six `bmf_*` values with
their resolved (templated) form, `user_keys` written to `config.user.yaml`, help rows
added/replaced, fresh-install vs update, whether the output-tree skeleton was created, and
whether legacy files were found and cleaned up. Then relay `module.yaml`'s `module_greeting` to
the user verbatim.

Once `user_name` and `communication_language` are known (from this run or pre-existing config),
use them for the remainder of the session.
