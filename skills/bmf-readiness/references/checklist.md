# Readiness Checklist (READINESS / WAVE_READY)

One checklist, two scopes. §1–§2 apply to both modes; §3 is PROGRAM-only; §4 is PER-WAVE-only;
§5 is the shared evaluation/registration procedure both modes finish with. Pass criteria mirror
`{bmf-skills-root}/bmf-orchestrator/references/gates.md` §9 — this file adds the evidence sources, the
blocking/non-blocking split, and the write procedure; it does not restate the gate's intent.

## 1. Context manifest (per mode)

```yaml
# PROGRAM mode
context:
  purpose: "Program-level READINESS check before Wave 0 opens"
  required:
    - 08-planning/schedule.json            # wave assignment, capacity used
    - .model/waves.json                    # W0..Wn, epics per wave, foundation flag
    - .model/backlog.json                  # DoR fields per epic/story (rollback, evidence, status)
    - decisions/DEC-*.md                    # open + decided entries
    - 04-migration/rollback-strategy.md
    - reports/testing-strategy.md          # characterization plan + differential harness design
    - .model/characterization.json
    - 08-planning/team-capacity.yaml
    - gates/*                               # every prior gate record (RECON..SCHEDULE)
  optional: [unknowns/*]
  excluded: [<raw repository files>, <full story bodies beyond DoR fields>]
```

```yaml
# PER-WAVE mode (wave N)
context:
  purpose: "WAVE_READY check for wave W<N> before IMPLEMENT opens"
  required:
    - 08-planning/waves/wave-NN.md          # this wave's entry_criteria/exit_criteria
    - .model/backlog.json                   # filtered to items with wave: W<N>
    - gates/MILESTONE-W<N-1>.md             # predecessor milestone state (N>0 only)
    - decisions/DEC-*.md                     # entries whose blocks[] touches a W<N> item
    - 04-migration/rollback-strategy.md      # entries for this wave's boundaries
  optional: [gates/READINESS-*.json]         # program-level result, for re-confirmation only
  excluded: [other waves' full story/task detail, raw repository files]
```

Resolve nothing eagerly beyond these slices (`artifact-protocol.md` §5).

## 2. Shared checks (both modes, scoped to PROGRAM = every wave / PER-WAVE = wave N only)

Each item below states: what it verifies, its evidence source, and whether a failure is
**BLOCKING** (forces `FAIL`) or **NON-BLOCKING** (forces `CONCERNS`, with a named acknowledgment
owner per `{bmf-skills-root}/bmf-orchestrator/references/gates.md` §9: "wave/delivery lead").

### 2.1 Foundation-first ordering — BLOCKING
Every epic with `foundation: true` in `.model/backlog.json` is assigned `wave: W0` in
`.model/waves.json`. No epic without `foundation: true` is assigned `W0` unless it has no
`depends_on` edge into a foundation epic (i.e. it genuinely has no foundation prerequisite).
Cross-check `08-planning/schedule.json.diagnostics` for any unresolved `FOUNDATION_ORDER` entry —
its presence alone is a BLOCKING finding regardless of manual inspection.

### 2.2 Blocking decisions decided or deferred — BLOCKING (undecided) / NON-BLOCKING (deferred)
For every `DEC-...` in `decisions/` whose `blocks[]` includes an item scheduled in scope (any
wave for PROGRAM, wave N for PER-WAVE): status is `DECIDED`, or explicitly `DEFERRED` with a
recorded rationale that names the non-blocking scope (which items remain safe to execute without
the decision, and why). `HUMAN_DECISION_REQUIRED` / `ARCHITECTURAL_DECISION_REQUIRED` /
`BUSINESS_DECISION_REQUIRED` still open on an in-scope item with no deferral recorded is
BLOCKING. A `DEFERRED` entry with recorded risk acceptance is NON-BLOCKING — surface it under
`RISKS` in the return block, acknowledgment owner = the `DEC-...` entry's `owner` field.

### 2.3 Characterization plan approved — BLOCKING
`gates/CHARACTERIZATION-*.md` has `status: PASS` or acknowledged `CONCERNS`;
`reports/testing-strategy.md` and `.model/characterization.json` resolve in the registry; every
capability in scope (PROGRAM: all; PER-WAVE: capabilities whose boundary's epic is in wave N) has
a characterization-target register entry, even if explicitly marked `deferred` with rationale
(an entry marked "no plan, no rationale" is BLOCKING; a capability legitimately outside scope is
not evaluated).

### 2.4 Differential harness ready — BLOCKING for in-scope critical capabilities, NON-BLOCKING otherwise
`.model/characterization.json` records a differential-harness design and, for every in-scope
boundary with `migration_mode: shadow-then-switch`, defined shadow-mode trigger criteria. The
Testcontainers plan covers every `testing.testcontainers[]` entry on in-scope boundaries
(`04-migration/boundaries.json`) — never accept an EF InMemory/SQLite substitute for a
behavior-critical DB dependency (`DESIGN-BRIEF.md` §3). Missing harness design for a `critical`/
`high` `business_criticality` capability is BLOCKING; a gap on `medium`/`low` is NON-BLOCKING.

### 2.5 Rollback strategies present — BLOCKING
Every in-scope backlog item with `kind: story` and `status` at or past `ready` has a non-empty
`rollback` field (`backlog-item.schema.json`) or is covered by an entry in
`04-migration/rollback-strategy.md` for its parent boundary. A story about to enter `IMPLEMENT`
(PER-WAVE mode, wave N) with no rollback anywhere is BLOCKING — this is the Definition of Ready
gate `DESIGN-BRIEF.md` §6 requires before any story executes.

### 2.6 Observability planned — BLOCKING for triggering capabilities, NON-BLOCKING otherwise
For every in-scope boundary matching the observability trigger
(`strangler_mode: capability|scheduling-ownership`, or `migration_mode: shadow-then-switch` —
comparison needs correlation IDs), an Observability foundation epic
(`{bmf-skills-root}/bmf-plan/references/epics.md` §3 trigger table) exists and is scheduled at or before the
triggering epic's wave. No triggering boundary in scope with no matching foundation epic anywhere
in `.model/backlog.json` is BLOCKING. If no in-scope boundary triggers the requirement, record
`NON-BLOCKING: not applicable` — do not fabricate an epic to satisfy this check.

### 2.7 Duplicate-execution protection — BLOCKING
Every in-scope boundary with `strangler_mode: scheduling-ownership|capability` and a
non-interactive entry point has its idempotency/job-claim/lock prerequisite (recorded in the
boundary's `prerequisites[]`, `{bmf-skills-root}/bmf-strategy/references/boundaries.md` §3) satisfied by a
foundation epic/task at `status: done` (or, PER-WAVE mode only, `ready` and scheduled to complete
before this wave's implementation of that boundary starts). This is a mandatory prerequisite
before a modern implementation shares a workload with legacy (`guardrails.md` §7) — never waived.

### 2.8 Environment/tooling prerequisites — BLOCKING
Foundation epics for test infrastructure/Testcontainers, CI/CD for the target host, and strangler
routing infrastructure (same trigger table as §2.6) are `status: done` for PER-WAVE mode wave
N ≥ 1, or `status: ready` and assigned `W0` for PROGRAM mode / wave 0's own check.

### 2.9 Team capacity confirmed — NON-BLOCKING (stale) / BLOCKING (absent or contradicted)
`08-planning/team-capacity.yaml` exists and its role→capacity values match
`08-planning/schedule.json.capacity` (no silent divergence between what was scheduled and what
was confirmed). Absent file, or a capacity value in `schedule.json` exceeding the confirmed
figure for a role active in scope, is BLOCKING. A confirmation with no re-verification since the
predecessor wave's milestone closed (PER-WAVE mode) is NON-BLOCKING — re-verify freshness, flag
for wave/delivery-lead acknowledgment rather than silently trusting a stale figure.

### 2.10 No FAIL gates outstanding — BLOCKING
Scan `gates/` for any record with `status: FAIL` that is not superseded by a later re-evaluation
of the *same* `gate` type reaching `PASS`/`CONCERNS`. PROGRAM mode scans `RECON` through
`SCHEDULE`; PER-WAVE mode additionally requires the predecessor wave's `IMPLEMENTATION`,
`VALIDATION`, and `MILESTONE` records to show no unresolved `FAIL`.

## 3. PROGRAM-mode specifics

Run §2.1–§2.10 with scope = the whole program (every wave in `.model/waves.json`). Additionally:

- Confirm Wave 0's epic set is non-empty and every epic in it has `foundation: true`
  (`DESIGN-BRIEF.md` §2 — Wave 0 is always a Foundation wave). An empty or non-foundation Wave 0
  is BLOCKING.
- Confirm no unresolved HIGH-severity `UNKNOWN-...` blocks any Wave-0 or Wave-1 item
  (`unknowns/`) — a HIGH unknown with an active, in-flight `SPIKE-...` is NON-BLOCKING (surface
  under OPEN QUESTIONS); one with no resolution path is BLOCKING.

## 4. PER-WAVE-mode specifics (wave N)

Run §2.1–§2.10 with scope = wave N's epics only (`.model/backlog.json` filtered `wave: W<N>`).
Additionally:

- **Predecessor milestone.** `N == 0` needs the PROGRAM `READINESS` gate at `PASS`/acknowledged
  `CONCERNS`. `N > 0` needs `gates/MILESTONE-W<N-1>.md` at `state: CLOSED` — `PASS`-but-not-
  `CLOSED` does not satisfy this (`artifact-protocol.md` §6 rule 11). Missing or not-`CLOSED` is
  BLOCKING and stops the check before evaluating anything else — do not evaluate a wave whose
  predecessor gate isn't final.
- **Entry criteria.** Every item in `08-planning/waves/wave-NN.md`'s `entry_criteria[]` is
  verified true against the artifact it names; unverifiable/false entries are BLOCKING.
- **Resource availability.** Wave N's concurrent epic count does not exceed `bmf_max_parallel_epics`
  against currently available (not merely nominal) capacity — a role already saturated by a
  still-open predecessor-wave remediation task is NON-BLOCKING but must be surfaced under RISKS.

## 5. Evaluation, gate write, and wave-file annotation

1. **Classify.** Collect every BLOCKING finding and every NON-BLOCKING finding from §2–§4.
2. **Decide status** (`gate.schema.json`):
   - `FAIL` — any BLOCKING finding present. List each in `blocking_findings`. Report `RECOVERY`
     naming the exact gap per item — never silently defer or auto-resolve.
   - `CONCERNS` — no BLOCKING findings, at least one NON-BLOCKING finding. Record
     `concerns_acknowledged_by` = the named owner from the item's check (§2.2, §2.4, §2.6, §2.9)
     — do not set `status: CONCERNS` without an owner recorded.
   - `PASS` — no BLOCKING or NON-BLOCKING findings.
3. **Write the gate.** `id`: `PROGRAM-READINESS-<seq>` (PROGRAM) or
   `WAVE-<NN>-READINESS-<seq>` (PER-WAVE); `gate: READINESS`; `phase`: `"READINESS"` or
   `"WAVE_READY W<N>"`; populate `findings`, `blocking_findings`, `warnings`, `evidence`,
   `approved_artifacts` (the artifacts each check resolved against). Persist under `gates/`
   (temp file → fsync → rename, `artifact-protocol.md` §6 rule 12) and update `manifest.json`'s
   gate history atomically.
4. **Annotate the wave file** (PER-WAVE mode; PROGRAM mode annotates `wave-00.md` only). Append
   to `08-planning/waves/wave-NN.md` a "Readiness confirmation" section: the `entry_criteria[]`
   list with a verified/not-verified mark per item, the gate id, and an ISO-8601 timestamp. This
   annotation *is* the wave activation record — no separate artifact family is created for it.
5. **Return** the structured findings block (`artifact-protocol.md` §4) per the SKILL.md Output
   section — references only, never the checklist's full working notes.
