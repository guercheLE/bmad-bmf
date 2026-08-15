---
name: bmf-characterize
description: Plan the characterization strategy for a legacy system's behavior before any migration code is written — selects high-value characterization targets from recon evidence, classifies observed behavior (intentional / accidental-but-depended-upon / definite-bug), specifies the golden-master fixture layout and business-level observation format, designs the Testcontainers-based real-infrastructure test plan, and designs the differential (legacy-vs-modern) harness including the shadow-mode variant. Read-only planning; writes no code or fixtures. Use when the user requests "characterize the legacy system", "plan characterization strategy", "golden master plan", "characterization approach", "CH", or when the BMF state machine reaches the CHARACTERIZE phase after RECON.
---

# Characterization Strategy

## Overview

Behavioral equivalence, not test-coverage percentage, is BMF's success metric (DESIGN-BRIEF.md
§3). This skill produces the **plan** that later phases execute against: which legacy behaviors
are worth freezing as golden masters, how each observed behavior is classified before anyone
decides to preserve or change it, the fixture layout and business-level observation format the
migration dev loop will fill in, the real-infrastructure (Testcontainers) test plan, and the
differential-harness design (including shadow mode) that will compare legacy vs modern output.

It does **not** run tests, capture fixtures, spin up containers, or touch the target repository
beyond reading it — that happens later, inside the migration dev loop (`bmf-implement`) and
cutover (`bmf-cutover`). This skill is pure discovery-phase planning, output only into the BMF
output tree.

Three sub-steps, each documented in its own reference file, followed by synthesis:

1. **Target selection & classification** → `references/strategy.md`
2. **Real-infrastructure test plan (Testcontainers)** → `references/testcontainers.md`
3. **Differential harness design** → `references/differential.md`

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config**: `{project-root}/_bmad/config.yaml` + `config.user.yaml` (root level and the
   `bmf` section); fallback `{bmf-skills-root}/config.yaml`; sensible defaults from
   `module.yaml` if both are absent (`bmf_output_folder` = `{project-root}/.migration`,
   `bmf_target_framework` = `net10.0`, `bmf_database_strategy` = `preserve`).
2. **Verify entry gate/preconditions**: read `{bmf_output_folder}/manifest.json` and
   `{bmf_output_folder}/gates/`. The RECON gate must be `PASS` (or `CONCERNS` with an
   acknowledgment recorded) and `.model/system.json` + the recon evidence set
   (`registry/index.json` entries of type `evidence`/`ART-RECON-*`) must exist. If RECON is
   missing or `FAIL`, do not proceed — report that `bmf-recon` must run/complete first (route
   back per `module-help.csv`, preceded-by `bmf-recon:analyze`).
3. **Detect intent & route**: no positional args (see `module-help.csv` row `bmf-characterize`).
   If the user's phrasing names a single sub-step ("just the fixture format", "testcontainers
   plan only", "differential design"), load only that reference file and resume from
   `manifest.json`'s last-completed step. Otherwise run all three steps in order, then synthesize
   (below). Each step is independently resumable — check `manifest.json` before re-deriving work
   already recorded in the registry.

## Read-only (binding)

This is a discovery-phase skill: per `guardrails.md` §1, never modify source, config, database
state, or install packages; never execute destructive or state-changing commands against the
target repository. The only writable location is `{bmf_output_folder}/…`. Capture a
`git status --porcelain` baseline before starting and confirm it is unchanged at the end.

## Delegation

Delegate only to the roles each reference file explicitly authorizes (`guardrails.md` §5) — no
recursive spawning. Independent category analyses are `PARALLEL_SAFE`; synthesis waits for all
inputs. Every delegation carries a context manifest (`artifact-protocol.md` §5) scoped to the
relevant recon evidence slice only — **never the whole repository, never the whole evidence
store**. Every delegate returns the structured findings block (`artifact-protocol.md` §4).

## Synthesis & gate

After the three steps complete, synthesize into `reports/testing-strategy.md` (human-readable:
target register summary, classification counts, fixture/observation conventions, infra plan,
harness + shadow-mode design) and evaluate the **CHARACTERIZATION** gate
(`{bmf-skills-root}/bmf-orchestrator/references/schemas/gate.schema.json`):

- **PASS**: every characterization-target category evaluated (even if some are explicitly
  deferred with rationale), behavior classification register complete for selected targets,
  fixture layout and observation format documented, Testcontainers plan covers every
  behavior-critical infrastructure dependency found in recon evidence, differential harness and
  shadow-mode trigger criteria defined, no unresolved HIGH-severity Unknown blocks a selected
  target, secrets-redaction confirmed on any illustrative fixture excerpts.
- **CONCERNS**: gaps exist but are explicit and acknowledged (e.g. an integration category
  deferred pending a Spike) — record `concerns_acknowledged_by`.
- **FAIL**: recon evidence insufficient to select targets, a read-only violation occurred, or a
  behavior-critical infra dependency has no test plan.

## Output

Write, then return references only (never content):

- `artifacts/characterization/*` — canonical target register, classification register,
  infra plan, harness design (registry-tracked, `ART-CHAR-*` IDs)
- `reports/testing-strategy.md` — human-readable synthesis
- `.model/characterization.json` — machine-readable mirror (targets, classifications, fixture
  paths, infra requirements) for downstream tooling
- `decisions/DEC-*.md` — definite-bug classifications and production-capture authorization
  (see `references/strategy.md`)
- `unknowns/UNKNOWN-*.md` — behaviors recon evidence could not resolve
- `gates/CHARACTERIZATION-*.md` — the gate artifact

Return format (`artifact-protocol.md` §4): `SUMMARY / FACTS / EVIDENCE / RISKS /
RECOMMENDATIONS / OPEN QUESTIONS / ARTIFACTS / GATE`.
