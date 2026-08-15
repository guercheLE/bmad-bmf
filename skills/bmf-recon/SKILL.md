---
name: bmf-recon
description: Inventories and analyzes a legacy .NET Framework repository read-only — cheap deterministic inventory first, then parallel specialist analysts producing evidence-backed findings, then a synthesized system model and RECON gate. Use when the user requests 'recon', 'reconnaissance', 'analyze the legacy repo', 'inventory the solution', or when bmf-orchestrator routes into the DISCOVER/ANALYZE phase.
---

# Reconnaissance

## Overview

`bmf-recon` is the first BMF phase skill. It turns an unfamiliar legacy repository into an
evidence-backed system model, strictly **read-only** (guardrails.md §1). It runs in three
stages:

- **Phase A — deterministic inventory.** Scripted `find`/`grep`/`dotnet` commands enumerate the
  repository's shape (solutions, projects, configs, markup, services, tests) into
  `repository-map.json` + evidence entries. No LLM guessing of facts (epistemics.md §6).
- **Phase B — parallel specialist analysts.** Up to 8 analysts (repository, dotnet, webforms,
  windows-service, database, integration, test, config-security) each receive a bounded context
  manifest slice of the inventory — never the repository, never each other's output — and
  return structured findings (artifact-protocol.md §4).
- **Phase C — synthesis + RECON gate.** Findings are merged into the canonical system model and
  the RECON gate is evaluated and persisted.

This skill never modifies the target repository, installs packages, or executes anything beyond
read commands (guardrails.md §1). The only writable location is `{bmf_output_folder}/…`.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `.config.user.yaml` (root level
   and `bmf` section); fall back to `{bmf-skills-root}/config.yaml`. Defaults:
   `bmf_output_folder = {project-root}/.migration`. Missing config is not fatal — proceed with
   defaults.
2. **Verify entry gate.**
   - `path` arg (legacy solution/folder) must be present and resolve to an existing directory.
     If missing, ask the user for it — do not guess a path.
   - If `{bmf_output_folder}/manifest.json` exists, confirm the recorded phase allows RECON
     (anytime the orchestrator hasn't already passed this gate, or `--resume`/re-run is
     explicit). Standalone invocation (no orchestrator run) is allowed; note it in the gate.
3. **Snapshot the read-only guarantee.** Run `git status --porcelain` at `path` (or, if not a
   git repo, record file count + latest mtime as a weaker baseline) *before* Phase A starts;
   persist the snapshot to `{bmf_output_folder}/manifest.json`. Re-run the same check at the end
   of Phase C; any tracked-file diff is a guardrail violation and forces `RECON` gate `FAIL`
   (guardrails.md §1) — report it to the user immediately rather than continuing.
4. **Detect intent and route.**
   - Default (no flags): run the full A → B → C sequence below.
   - `--resume`: read `manifest.json`'s last-completed step and continue from there instead of
     redoing finished work (output-tree.md).
   - Otherwise treat unrecognized args as the `path`.
5. **Route to references, loaded only when that step runs:**
   - Phase A → `./references/inventory.md`.
   - Phase B → the analyst brief(s) under `./references/analysts/*.md` that apply to what
     Phase A found (e.g. skip `windows-service.md` if inventory found no `ServiceBase`
     implementations; skip `webforms.md` if no `.aspx`/`.ascx`/`.master` files exist). Load only
     the briefs a given repo needs.
   - Phase C → `./references/synthesis.md`.

## Phase A — inventory

Run `./references/inventory.md`. It produces `repository-map.json` (working artifact under
`artifacts/recon/`) plus `EVID-*` entries with provenance. This is the *only* source of facts —
specialists reason over its slices, they do not re-scan the repository themselves.

## Phase B — specialist delegation

Each analyst is invoked with a context manifest per artifact-protocol.md §5 — `required` /
`optional` / `excluded` refs into `repository-map.json`, never file contents, never the whole
repo. Classify each delegation `PARALLEL_SAFE` (guardrails.md §5): all 8 analysts below are
mutually independent and run concurrently; none writes another's artifact.

| Analyst | Brief | Runs when |
| --- | --- | --- |
| Repository/Solution | `analysts/repository.md` | always |
| .NET Runtime & Dependencies | `analysts/dotnet.md` | always |
| WebForms/ASP.NET | `analysts/webforms.md` | `.aspx`/`.ascx`/`.master` found |
| Windows Service Workloads | `analysts/windows-service.md` | `ServiceBase`/service host found |
| Database & Data-Access | `analysts/database.md` | ADO.NET/EF/SQL evidence found |
| External Integration | `analysts/integration.md` | WCF/ASMX/HTTP/MQ/SMTP evidence found |
| Test Coverage | `analysts/test.md` | always (even zero test projects is a finding) |
| Configuration & Secrets | `analysts/config-security.md` | always |

Each analyst returns the artifact-protocol.md §4 structured block. Collect all blocks before
Phase C — synthesis waits for its inputs (guardrails.md §5).

## Phase C — synthesis + gate

Run `./references/synthesis.md`. It merges specialist artifacts into `01-current-state/*` and
`.model/system.json`, evaluates the `RECON` gate against `gate.schema.json`
(`{bmf-skills-root}/bmf-orchestrator/references/schemas/gate.schema.json`), and persists
it under `gates/`.

## Output

Return references only, never content (artifact-protocol.md §4/§7):

```
SUMMARY: <what was inventoried, how many analysts ran, gate result>
ARTIFACTS: [ART-SYSTEM-..., ART-RECON-... refs into 01-current-state/, artifacts/recon/]
EVIDENCE: [EVID-... refs]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... refs, if any]
GATE: RECON <PASS|CONCERNS|FAIL>
```

On `PASS`/acknowledged `CONCERNS`, control returns to `bmf-orchestrator`, which may route to
`bmf-characterize`. `FAIL` blocks the transition (guardrails.md §8).
