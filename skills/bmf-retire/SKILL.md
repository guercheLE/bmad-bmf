---
name: bmf-retire
description: Plans and executes the per-component legacy retirement sequence — validated in production, observation window expired, disable the legacy path, remove references, delete code/config/deployment, uninstall the service — with WebForms-page and Windows-Service specific sequences, and produces the RETIREMENT gate answering whether nothing meaningful remains on the legacy path. Use when the user requests 'retire', 'retirement plan', 'decommission', 'remove legacy code', 'delete legacy page', 'uninstall service', 'legacy cleanup', or the orchestrator routes into the RETIREMENT phase after a capability's cutover observation passes.
---

# BMF Retirement

## Overview

`bmf-retire` owns the final **RETIREMENT** phase (`DESIGN-BRIEF.md` §4) for one legacy component
at a time, after `bmf-cutover`'s Observe stage returns `verdict: PASS` for the capability it
belongs to. It executes the per-component retirement sequence from the brief — **validated in
production → observation expired → disable the legacy path → remove references → delete
code/config/deployment → uninstall the service** — with technology-specific mechanics for
WebForms pages and Windows Services, and closes with the **RETIREMENT** gate: does nothing
meaningful remain on the legacy path for this component?

RETIREMENT is **implementation-phase, not analysis-phase** (`guardrails.md` §1 read-only list is
DISCOVER..READINESS only). `bmf-retire` deletes legacy code, config, and deployment artifacts —
but only the specific component's own footprint named in its Migration Boundary and RETIRE-stage
story, never anything wider. Deletion is the point of no return: it executes only after an
explicit human confirmation is recorded, mirroring `bmf-cutover`'s switch-approval discipline.

**Binding constraint carried through every step:** *the legacy system stays buildable and runnable
until every capability it serves is validated in production and formally retired*
(`guardrails.md` §7). A component shared with a still-active legacy capability is never deleted
outright — see §5 of `references/retirement.md`.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml` (root level,
   then `bmf` section); fall back to `{bmf-skills-root}/config.yaml`. Defaults if missing:
   `bmf_output_folder={project-root}/.migration`, `bmf_wave_milestones=mandatory`,
   `bmf_max_parallel_epics=4`.
2. **Verify entry gate.** The capability's `ART-CUTOVER-...` observation report (or, for a
   `pattern: retire` boundary with no runtime cutover, the equivalent DISCOVER-stage confirmation
   evidence) must show `verdict: PASS`. If missing, do not proceed — report `RECOVERY` naming the
   gap and recommend `bmf-cutover:cutover`.
3. **Resolve the target component(s)** from an explicit id/name in args or keywords, or from the
   capability's `boundary.legacy` block (entry_points/services/database/integrations) when a
   capability id is given instead of a single component. If nothing is named, list components
   whose cutover is `PASS` but not yet retired, and ask which to run — or, on an explicit "is
   everything retired" / "retirement status" request, evaluate the `RETIREMENT` gate across all of
   them without performing new deletions.
4. **Route.** Always load `./references/retirement.md` — it covers the general sequence, the
   WebForms and Windows-Service specializations, the shared-component rule, and the gate. Detect
   which specialization applies from the boundary's `legacy` block (`.aspx`/`.ascx` entries →
   WebForms sequence; a `ServiceBase`/Windows-Service entry point → Windows-Service sequence;
   otherwise the general sequence alone). For deeper technology mechanics, consult
   `bmf-pack-dotnet` — this file states the retirement-specific steps, not general WebForms/Windows
   Service architecture.

## Binding principles

- **Preconditions are verified, not re-derived.** "Validated in production" and "observation
  expired" are read from `bmf-cutover`'s Observe report — this skill does not re-run shadow/switch
  logic.
- **Zero-remaining-references is proven, not assumed** (`epistemics.md` §6): use deterministic
  reference search (grep/LSP "find references") before removing anything; cite the search result
  as evidence.
- **Legacy stays buildable until fully retired** (`guardrails.md` §7): before deleting any
  component, check `04-migration/dependency-graph.json` and `02-capabilities/context-map.md` for
  other live (not-yet-retired) dependents. A shared, still-needed component is never deleted —
  defer it, and confirm the legacy solution still builds after each deletion that isn't the final
  one.
- **Delete and uninstall require recorded human confirmation**, captured on the retirement record
  before those specific steps execute — never inferred from a prior approval of a different
  component or of the earlier switch.
- Every finding is labeled FACT/INFERENCE/RECOMMENDATION with CONFIDENCE (`epistemics.md` §1); a
  "no remaining references" claim is a FACT only when the search evidence is attached.
- A component that cannot be fully retired (shared, disputed ownership, unclear footprint) becomes
  an `UNKNOWN-...` or a documented deferral — never silently marked done.
- Delegation is bounded by a context manifest (`artifact-protocol.md` §5); reference search across
  independent components is `PARALLEL_SAFE`, the shared-dependency check and the delete/uninstall
  execution are `SEQUENTIAL` and gated on the recorded human confirmation.
- IDs (`ART-RETIRE-...`) are allocated centrally by the registry; agents propose, the registry
  assigns.

## Output

Each delegated task returns the `artifact-protocol.md` §4 structured block. The skill's own
completion returns:

```
SUMMARY: <component(s), sequence stage reached, deferrals, gate result>
ARTIFACTS: [ART-RETIRE-... refs into artifacts/implementation/]
EVIDENCE: [EVID-... refs — reference-search results proving zero remaining callers]
RISKS: [shared components deferred due to other live dependents, if any]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... refs, if any]
GATE: RETIREMENT <PASS|CONCERNS|FAIL>
```

On `PASS`/acknowledged `CONCERNS`, control returns to `bmf-orchestrator`. `bmf-retire` has no
`followed-by` phase — a `PASS` closes out this component's (and, once every component of the
program is retired, the program's) migration. `FAIL` blocks and names exactly what remains on the
legacy path (`guardrails.md` §8).
