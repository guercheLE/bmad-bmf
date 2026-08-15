---
name: bmf-strategy
description: Maps legacy business capabilities from specialist recon/characterization reports (never the raw repository) and, once target architecture exists, constructs per-capability migration boundaries (Migration Slices) with strangler strategy selection. Use when the user requests a 'capability map', 'business capabilities', 'domain map', 'migration boundary', 'Migration Slice', 'strangler mode', 'strangler strategy', or the orchestrator routes to the STRATEGIZE or BOUNDARIES state.
---

# BMF Strategy (Capabilities & Boundaries)

## Overview

`bmf-strategy` owns two non-adjacent states in the BMF lifecycle
(`DESIGN-BRIEF.md` §4: `... CHARACTERIZE → STRATEGIZE → ARCHITECT → BOUNDARIES → PLAN ...`):

1. **STRATEGIZE** — derive the business capability map from `bmf-recon`/`bmf-characterize`
   specialist findings (never the raw repository). Tags each capability
   `kind: business | shared-enterprise` (shared-enterprise → foundation-first, `DESIGN-BRIEF.md`
   §2). Produces `02-capabilities/*` and the **STRATEGY** gate. Unblocks `bmf-architect`.
2. **BOUNDARIES** — once `bmf-architect` has produced target architecture (ARCHITECTURE gate),
   construct one Migration Boundary (Migration Slice) per capability: legacy footprint, target
   shape, strangler mode, migration adapter/anti-corruption rules, testing requirements, and an
   algorithmic risk score. Produces `04-migration/*` and the **BOUNDARY** gate. Unblocks
   `bmf-plan`.

The skill is invoked twice across one program run — once for each state — and detects which one
applies from persisted gate state rather than assuming a fixed order.

Strictly **read-only** on the target repository (`guardrails.md` §1): this skill and every
subagent it delegates to may only write under `{bmf_output_folder}`. Neither step re-reads the
repository — both consume only artifacts already produced by earlier phases.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml` (root level,
   then `bmf` section); fallback `{bmf-skills-root}/config.yaml`. Defaults if missing:
   `bmf_output_folder={project-root}/.migration`, `bmf_wave_milestones=mandatory`,
   `bmf_max_parallel_epics=4`.
2. **Verify entry gate and detect state** (from `{bmf_output_folder}/gates/` and args/keywords):
   - No `STRATEGY` gate artifact yet, or args/keywords mention "capabilities", "capability map",
     "domain", "strategize" → **STRATEGIZE**. Precondition: `CHARACTERIZATION` gate exists with
     `status: PASS` or acknowledged `CONCERNS`. If missing, do not proceed — report `RECOVERY`
     naming the missing precondition and recommend `bmf-characterize:characterize`.
   - `STRATEGY` gate is `PASS`/acknowledged-`CONCERNS` and no `BOUNDARY` gate yet, or
     args/keywords mention "boundary", "boundaries", "Migration Slice", "strangler" →
     **BOUNDARIES**. Precondition: `ARCHITECTURE` gate exists with `status: PASS` or acknowledged
     `CONCERNS`, and `03-target/architecture.md` resolves in the registry. If missing, report
     `RECOVERY` and recommend `bmf-architect:architect`.
   - Both gates already `PASS`/acknowledged `CONCERNS` and no override keyword → treat as a
     re-run request; ask which state to redo rather than silently recomputing either.
3. **Route to references, loaded only for the detected state:**
   - STRATEGIZE → `./references/capability-mapping.md`.
   - BOUNDARIES → `./references/boundaries.md`, which loads `./references/strangler.md` for mode
     mechanics, duplicate-execution protections, and the shadow-mode option.

## Binding principles (apply in both states)

- **Evidence or it doesn't ship** (`guardrails.md` §4): every capability and every boundary
  field traces to `EVID-...` refs already produced by `bmf-recon`/`bmf-characterize`; nothing is
  invented from names or folder structure.
- Every finding is labeled FACT/INFERENCE/RECOMMENDATION with CONFIDENCE (`epistemics.md` §1);
  domain grouping and strangler-mode choice are INFERENCE, never presented as FACT.
- **Humans decide** frontend technology, a single scheduler/worker technology, and database
  engine changes (`guardrails.md` §3) — both steps file `DEC-...` entries and reference them,
  never guess `target.host` or a database target.
- Ambiguity becomes an `UNKNOWN-...`, not a forced decision; high-severity unknowns spawn a
  Spike and block dependents (`epistemics.md` §4).
- Delegation is hierarchical and bounded by a context manifest (`artifact-protocol.md` §5) —
  `required`/`optional`/`excluded` artifact refs, never the whole repository, never the whole
  artifact store. Independent per-domain/per-capability work is `PARALLEL_SAFE`; synthesis is
  `SEQUENTIAL` (`guardrails.md` §5).
- IDs (`CAP-...`, `BND-...`) are allocated centrally by the registry; agents propose, the
  registry assigns (`artifact-protocol.md` §1).

## Output

Each delegated task returns the `artifact-protocol.md` §4 structured block — references only,
never content dumps.

STRATEGIZE:
```
SUMMARY: <domains found, capability count, business vs shared-enterprise split, gate result>
ARTIFACTS: [ART-CAP-... refs into 02-capabilities/]
EVIDENCE: [EVID-... refs]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... refs, if any]
GATE: STRATEGY <PASS|CONCERNS|FAIL>
```

BOUNDARIES:
```
SUMMARY: <boundary count, strangler-mode split, risk distribution, gate result>
ARTIFACTS: [ART-BND-... refs into 04-migration/]
RISKS: [BND-... refs sorted by risk level]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... / DEC-... refs, if any]
GATE: BOUNDARY <PASS|CONCERNS|FAIL>
```

On `PASS`/acknowledged `CONCERNS`, control returns to `bmf-orchestrator`, which routes STRATEGIZE
output to `bmf-architect` and BOUNDARIES output to `bmf-plan`. `FAIL` blocks the transition
(`guardrails.md` §8).
