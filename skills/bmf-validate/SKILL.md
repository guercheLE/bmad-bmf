---
name: bmf-validate
description: Validate a completed wave against the legacy behavioral oracle (differential, integration via Testcontainers, data reconciliation, performance/security where required, rollback-procedure and deployment verification) and run the transactional wave milestone (OPEN→VALIDATING→PASS|FAIL→CLOSED) that gates the next wave. Use when the user requests 'validate wave', 'wave validation', 'run milestone', 'close milestone', 'differential test wave', 'rollback verification', or the orchestrator routes to the VALIDATE or MILESTONE state for a wave.
---

# BMF Validate (Wave Validation & Milestone)

## Overview

`bmf-validate` owns the last two states of the per-wave loop (`DESIGN-BRIEF.md` §4:
`... WAVE_READY → IMPLEMENT → VALIDATE → MILESTONE ...`). One invocation, scoped to a wave arg,
spans both:

1. **VALIDATE** — run the wave validation suite against the wave's completed epics/stories/
   tasks: full differential run (legacy vs modern, business-level observations only,
   `DESIGN-BRIEF.md` §3), integration tests against real infrastructure (Testcontainers), data
   reconciliation, performance/security validation where required, rollback-procedure rehearsal,
   deployment verification. Every activity is `PARALLEL_SAFE` (`delegation.md` §3) — dispatched
   together, synthesized once all return. Produces the **VALIDATION** gate.
2. **MILESTONE** — the wave barrier: sequential, transactional, under an exclusive lock
   (`artifact-protocol.md` §6 rules 6/8/9/11): `OPEN → VALIDATING → PASS|FAIL → CLOSED`. Only
   `CLOSED` activates the next wave. Evaluates `required_checks` with evidence, routes to human
   approval when `bmf_wave_milestones: mandatory`, and on `FAIL` opens program `RECOVERY` without
   advancing the wave. Produces the **MILESTONE** gate.

The only state in this pair that touches source is upstream `IMPLEMENT` (`bmf-implement`).
`bmf-validate` runs tests and rehearsals against already-implemented code and writes only under
`{bmf_output_folder}` (`guardrails.md` §1) — the validation suite may execute build/test/
Testcontainers commands but must never modify source, config, or DB schema, and never write to a
production system.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml` (root level,
   then `bmf` section); fallback `{bmf-skills-root}/config.yaml`. Defaults if missing:
   `bmf_output_folder={project-root}/.migration`, `bmf_wave_milestones=mandatory`,
   `bmf_max_parallel_epics=4`.
2. **Resolve the wave and verify entry gate.** Parse `{wave}` from args (required — e.g.
   "validate wave 2", `--wave W02`); normalize to `W<NN>`. Confirm `{bmf_output_folder}/gates/`
   holds an `IMPLEMENTATION` gate for this wave with `status: PASS` or acknowledged `CONCERNS`,
   and that `.model/backlog.json` shows every epic listed in
   `08-planning/waves/wave-<NN>.md` at `status: done`. If either is missing, do not proceed —
   report `RECOVERY` naming the gap and recommend `bmf-implement:execute {wave}`.
3. **Detect intent and route:**
   - no further args / "validate", "validate wave" → full run: `references/validation.md`
     first (produces the VALIDATION gate); only on `PASS`/acknowledged `CONCERNS` continue to
     `references/milestone.md` (produces the MILESTONE gate). A VALIDATION `FAIL` stops here —
     report `RECOVERY`, never open the milestone transaction.
   - `--validation-only` / "run validation", "differential only" → `references/validation.md`
     only.
   - `--milestone-only` / "run milestone", "close milestone" → skip straight to
     `references/milestone.md`; requires an existing VALIDATION gate `PASS`/acknowledged
     `CONCERNS` for this wave already on record, else `RECOVERY`.
   - `--recheck <check-name...>` / "re-run rollback check", "re-validate <activity>" →
     `references/validation.md` scoped to only the named activity/activities (`retry` per
     `state-machine.md` §4 — never redo the whole suite for one failing check); if the milestone
     is already `OPEN`/`VALIDATING`, re-enter `references/milestone.md` afterward to
     re-evaluate.

## Binding principles (apply in both states)

- **Behavioral equivalence is the metric, not coverage percentage** (`DESIGN-BRIEF.md` §3):
  differential and reconciliation checks compare business-level observations only — never raw
  DB rows (audit columns, GUIDs, timestamps may legitimately differ).
- **Real infrastructure for behavior-critical checks**: integration tests run against
  Testcontainers (SQL Server, RabbitMQ, Redis, Azurite, WireMock, SMTP) — never EF InMemory/
  SQLite substitutes (`DESIGN-BRIEF.md` §3).
- Every finding is labeled FACT/INFERENCE/RECOMMENDATION with CONFIDENCE (`epistemics.md` §1);
  a check result is FACT (pass/fail observed), a risk judgment built on it is INFERENCE.
- **Never hold a lock while invoking an LLM** (`artifact-protocol.md` §6 rule 8) — all reasoning
  about check results happens before the milestone transaction's lock is acquired; the locked
  section is only the deterministic state write + registry update.
- Wave ordering is a program control, not a suggestion (`guardrails.md` §8): no CLOSED
  milestone, no next wave — even when no functional dependency would otherwise block it.
- Delegation is hierarchical and bounded by a context manifest (`artifact-protocol.md` §5) —
  `required`/`optional`/`excluded` artifact refs scoped to this wave's epics/stories/tasks and
  golden-master fixtures, never other waves' backlog, never the whole repository.
- Analysis subagents this skill delegates to are the validation-activity runners named in
  `references/validation.md` — no further delegation from them (`delegation.md` §1, no
  recursive spawning).

## Output

Each delegated activity returns the `artifact-protocol.md` §4 structured block. This skill's own
return, per step:

VALIDATE:
```
SUMMARY: <activities run, pass/fail counts, gate result>
ARTIFACTS: [ART-... refs into artifacts/implementation/validation-*]
EVIDENCE: [EVID-... / fixture refs]
RISKS: [discrepancies found, sorted by severity]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... refs, if any]
GATE: VALIDATION <PASS|CONCERNS|FAIL>
```

MILESTONE:
```
SUMMARY: <milestone id, wave, final state, required_checks pass/fail split>
ARTIFACTS: [milestone record ref, gates/ ref]
RISKS: [any FAIL-ed checks and their remediation routing]
GATE: MILESTONE <PASS|CONCERNS|FAIL>
```

On MILESTONE `CLOSED` with a `PASS` decision, control returns to `bmf-orchestrator`, which
activates `WAVE_READY` for the next wave (or routes to `bmf-cutover` if this was the program's
last wave). A `FAIL` decision still reaches `CLOSED` (the transaction always ends) but the
*program* enters `RECOVERY` — the wave does not advance (`state-machine.md` §2.14).
