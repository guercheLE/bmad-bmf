---
name: bmf-cutover
description: Runs the shadow → switch → observe production cutover sequence for one migrated capability — the modern implementation observes real production input with no side effects, ownership transfers only after duplicate-execution protection is verified and a human approves the switch, then a metrics window with named rollback triggers confirms the switch held. Use when the user requests a 'cutover', 'shadow mode', 'shadow comparison', 'switch traffic', 'ownership transfer', 'production cutover', 'observation window', 'rollback trigger', or the orchestrator routes into the CUTOVER phase for a capability whose wave milestone is CLOSED.
---

# BMF Cutover

## Overview

`bmf-cutover` executes the **CUTOVER** phase (`DESIGN-BRIEF.md` §4) for one capability at a time,
after its wave's `MILESTONE` record reaches `CLOSED` (`bmf-validate`). It runs the three-stage
production cutover sequence from `DESIGN-BRIEF.md` §3 and `guardrails.md` §7:

1. **Shadow** — the modern implementation observes real production input, produces **no side
   effects**, and its business-level observations are compared against the legacy path's actual
   output. Critical capabilities always run this before switch.
2. **Switch** — the ownership-transfer record is drafted, duplicate-execution protection is
   verified, and a named human explicitly approves before ownership actually moves. The switch
   stays reversible for the entire observation window.
3. **Observe** — a metrics window with rollback triggers named *before* the window opens confirms
   the switch held in production. A `PASS` verdict is a required input to the `RETIREMENT` gate
   `bmf-retire` evaluates later.

CUTOVER is **implementation-phase, not analysis-phase** (`guardrails.md` §1 lists DISCOVER..
READINESS as read-only; CUTOVER is not in that list). Even so, `bmf-cutover` itself never edits
legacy or modern source — it verifies preconditions, produces cutover records, and gates the
actual ownership-transfer action behind human approval. The mechanism it flips (router rule,
feature flag, job-ownership claim) is the one the capability's own SWITCH story already built and
tested; this skill records and gates that action, it does not invent a new one.

There is **no `CUTOVER` gate** — `DESIGN-BRIEF.md` §5's 13-gate list does not include one; this
phase produces **cutover records** instead. Its Observe output feeds `bmf-retire`'s `RETIREMENT`
gate as the "validated in production, observation expired" precondition.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml` (root level,
   then `bmf` section); fall back to `{bmf-skills-root}/config.yaml`. Defaults if missing:
   `bmf_output_folder={project-root}/.migration`, `bmf_wave_milestones=mandatory`,
   `bmf_max_parallel_epics=4`.
2. **Verify entry gate.** The capability's wave must have a `milestone.schema.json` record in
   state `CLOSED`, and its SWITCH/OBSERVE stories (`backlog-item.schema.json`,
   `lifecycle_stage: switch|observe`) must exist with `status: ready` or later. If either is
   missing, do not proceed — report `RECOVERY` naming the gap and recommend `bmf-validate:validate`.
3. **Resolve the target capability** from `{capability: capability id}` (`CAP-...`/`BND-...`) or
   keywords. If absent or ambiguous, list capabilities whose wave milestone is `CLOSED` and ask
   which one — never guess.
4. **Detect stage from existing records** under
   `artifacts/implementation/cutover-<capability>.md` (none yet → start at Shadow), then load
   `./references/cutover.md`, which covers all three stages (they share one context manifest and
   one record family):
   - No shadow report, or "shadow" → §2 (Shadow).
   - Shadow `PASS` (or `direct-switch` boundary), no switch record → §3 (Switch).
   - Switch record `APPROVED`+executed, no observation report → §4 (Observe).
   - Observation `PASS` → report cutover complete; recommend `bmf-retire:retire`.

## Binding principles

- **Shadow produces no side effects.** A shadow run that writes, sends, or mutates anything is a
  harness defect, not a passed shadow stage — block switch until fixed.
- **Compare business-level observations, never raw DB rows** (`DESIGN-BRIEF.md` §3) — audit
  columns, GUIDs, and timestamps may legitimately differ between legacy and modern.
- **Duplicate-execution protection is a prerequisite, verified BEFORE switch** (`guardrails.md`
  §7) — idempotency, job claims, or distributed locks must be evidenced whenever modern and legacy
  could process the same workload concurrently, however briefly. Unverifiable → switch does not
  proceed; report `RECOVERY`.
- **The switch is human-approved, never autonomous.** The switch record reaches `APPROVED`
  (`artifact-protocol.md` §2 lifecycle) only after a named human signs off; `bmf-cutover` never
  self-approves and never triggers the transfer before that approval is recorded.
- **Ownership transfer is reversible for the whole observation window** (`guardrails.md` §7) — the
  switch record names the exact rollback mechanism (inherited from the story's `rollback` field)
  and it must already be *verified*, not merely described.
- Every finding is labeled FACT/INFERENCE/RECOMMENDATION with CONFIDENCE (`epistemics.md` §1); a
  shadow discrepancy is a FACT, its root cause an INFERENCE until confirmed.
- A shadow discrepancy or a fired rollback trigger routes back to `bmf-implement` (fix) or becomes
  an `UNKNOWN-...` (unexplained) — never silently waived.
- Delegation is bounded by a context manifest (`artifact-protocol.md` §5); shadow comparison and
  precondition verification are `PARALLEL_SAFE`, the switch decision itself is `SEQUENTIAL` and
  exclusive (`artifact-protocol.md` §6 rule 6). **Never hold a lock while invoking an LLM** (rule 8).
- IDs (`ART-CUTOVER-...`) are allocated centrally by the registry; agents propose, the registry
  assigns.

## Output

Each delegated task returns the `artifact-protocol.md` §4 structured block. The skill's own
completion for the current stage returns:

```
SUMMARY: <capability, stage reached (shadow/switch/observe), outcome>
ARTIFACTS: [ART-CUTOVER-... refs into artifacts/implementation/]
EVIDENCE: [EVID-... refs backing shadow comparison / precondition verification]
RISKS: [discrepancies, near-threshold triggers, if any]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... refs, if any]
STATUS: SHADOW <PASS|FAIL> | SWITCH <DRAFT|APPROVED> | OBSERVE <IN-WINDOW|PASS|ROLLED-BACK>
```

There is no phase gate to block on. On Observe `PASS`, control returns to `bmf-orchestrator`,
which routes the capability to `bmf-retire`. A `ROLLED-BACK` observation returns the capability to
`bmf-implement`, with the rollback record as input.
