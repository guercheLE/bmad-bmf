---
name: bmf-readiness
description: Pre-flight go/no-go check before migration execution starts — program-level READINESS before Wave 0, then reused as the lightweight WAVE_READY entry check before every subsequent wave. Verifies foundation enablers are scheduled first, blocking Decision Register entries are decided or consciously deferred, the characterization plan and differential harness are ready, every about-to-execute story has a rollback strategy, observability is planned, team capacity is confirmed, duplicate-execution protection is in place, and no upstream gate is left FAIL. Use when the user requests 'readiness check', 'are we ready to start implementation', 'pre-flight wave N', 'wave activation', 'go/no-go', or the orchestrator routes to the READINESS or WAVE_READY state after SCHEDULE (or after a predecessor wave's MILESTONE closes).
---

# BMF Readiness

## Overview

`bmf-readiness` is the state machine's last checkpoint before code changes (`DESIGN-BRIEF.md`
§4: `... SCHEDULE → READINESS → [per wave: WAVE_READY → IMPLEMENT → VALIDATE → MILESTONE] ...`).
It never re-derives evidence — every check reads artifacts already produced by earlier phases
(`schedule.json`, the backlog, the Decision Register, the characterization plan, rollback
strategies, team capacity) and asks a single question per dimension: is this safe to open? It is
invoked **twice per program, differently scoped**, both times evaluated against the same
`READINESS` gate type (`gate.schema.json`):

1. **Program-level READINESS** — once, after `SCHEDULE` passes and before Wave 0 opens. Full
   checklist, program-wide scope. Gate id e.g. `PROGRAM-READINESS-01`.
2. **Per-wave WAVE_READY** — once per wave (including Wave 0's own lightweight pass), before that
   wave's `IMPLEMENT` state opens. Same checklist, scoped to the wave about to open plus its
   predecessor's `MILESTONE` state. Gate id e.g. `WAVE-02-READINESS-01`.

Both modes are a **self-contained deterministic checklist run by the skill itself** — no
specialist delegation (`delegation.md` §2: "one call per invocation"). Every criterion resolves
from a small, already-registered artifact slice; nothing here re-reads the target repository.

Strictly **read-only** on the target repository (`guardrails.md` §1): the only writable location
is `{bmf_output_folder}/…`.

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml` (root level,
   then `bmf` section); fallback `{bmf-skills-root}/config.yaml`. Defaults if missing:
   `bmf_output_folder={project-root}/.migration`, `bmf_wave_milestones=mandatory`,
   `bmf_max_parallel_epics=4`.
2. **Verify entry gate and detect mode:**
   - Read `{bmf_output_folder}/manifest.json` for current state and active wave; fall back to
     args/keywords ("wave N", "pre-flight wave N") when invoked outside the orchestrator loop.
   - No `READINESS` gate artifact yet for the program → **PROGRAM mode**. Precondition:
     `gates/` holds a `SCHEDULE` gate with `status: PASS` or acknowledged `CONCERNS`, and
     `08-planning/schedule.json` + `.model/waves.json` resolve in the registry. If missing, do
     not proceed — report `RECOVERY` naming the gap and recommend `bmf-schedule:schedule`.
   - Program `READINESS` already `PASS`/acknowledged `CONCERNS`, and a wave `N` is requested (or
     is the next unopened wave per `manifest.json`) → **PER-WAVE mode** for wave `N`.
     Precondition: `08-planning/waves/wave-NN.md` resolves, and either `N == 0` or wave `N-1`'s
     `gates/MILESTONE-W<N-1>.md` has `state: CLOSED`. If the predecessor milestone is not
     `CLOSED`, do not proceed — this is the enforcement point for "wave ordering is a program
     control, not a suggestion" (`guardrails.md` §8) — report `RECOVERY`, never open the wave.
   - Program `READINESS` is `FAIL`, or a requested wave's predecessor milestone is `FAIL`/absent
     → do not proceed; report `RECOVERY`.
3. **Route.** Load `./references/checklist.md` and run the section matching the detected mode
   (§3 PROGRAM or §4 PER-WAVE); it also defines the gate write and the wave-file annotation.

## Binding principles

- **No delegation.** All checklist items resolve from already-registered artifacts the skill
  reads directly (small slices, never the whole registry) — `guardrails.md` §5 authorizes no
  specialist role for this skill; do not invent one.
- **Escalate, never waive.** An unresolved blocking item is a `FAIL` reported to `RECOVERY`, not
  something the skill quietly defers or marks done on its own authority (`guardrails.md` §8).
- **Decisions that belong to humans stay undecided here.** A blocking `DEC-...` is checked for
  `DECIDED` status or an explicit, risk-accepted `DEFERRED` with recorded non-blocking scope —
  `bmf-readiness` never flips a decision's status itself (`guardrails.md` §3).
- **Wave ordering is a program control** (`guardrails.md` §8): PER-WAVE mode never evaluates, let
  alone passes, a wave whose predecessor milestone is not `CLOSED` — even absent a functional
  dependency between the waves.
- Every finding is labeled FACT/INFERENCE/RECOMMENDATION with CONFIDENCE (`epistemics.md` §1);
  every blocking/non-blocking classification cites the artifact it rests on.

## Output

`gates/READINESS-*.json` (program mode) or `gates/WAVE-<NN>-READINESS-*.json` (per-wave mode),
each conforming to `gate.schema.json` with `gate: READINESS`; `08-planning/waves/wave-NN.md`
annotated in place with a "Readiness confirmation" section (entry criteria + verification
evidence + timestamp) — this is the wave activation record, not a new artifact family. Return
artifact references and the structured findings block (`artifact-protocol.md` §4) — never
content dumps:

```
SUMMARY: <mode, scope (program | wave N), blocking-item count, gate result>
EVIDENCE: [EVID-.../DEC-.../gate refs the checks resolved against]
RISKS: [any CONCERNS items and their acknowledgment owner]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... refs, if any still open in scope]
ARTIFACTS: [gate ref, annotated wave-NN.md ref]
GATE: READINESS <PASS|CONCERNS|FAIL>
```

`PASS`/acknowledged `CONCERNS` (program mode) returns control to `bmf-orchestrator`, which enters
the per-wave loop at `WAVE_READY` for Wave 0. `PASS`/acknowledged `CONCERNS` (per-wave mode)
routes to `bmf-implement:execute {wave}`. `FAIL` blocks the transition in both modes
(`guardrails.md` §8) — the wave does not open.
