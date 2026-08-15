# Cutover: Shadow → Switch → Observe

One capability's cutover produces three records in one file, appended in order — each section
immutable once its artifact is committed (`artifact-protocol.md` §2, §6 rule 2: append, don't
mutate). A re-run of a stage appends a new dated section; it never edits a prior one.

## 1. Inputs (context manifest)

```yaml
context:
  purpose: "Cut over CAP-014 to the modern implementation"
  required:
    - ART-BND-0xx              # migration boundary: strategy.migration_mode, prerequisites, testing
    - ART-STORY-0xx.yyy         # the SWITCH/OBSERVE stories and their `rollback` field
    - M<wave>                  # the wave's milestone record, must be CLOSED
  optional:
    - ART-CUTOVER-...          # a prior shadow/switch record for this capability, on a re-run
    - DEC-...                  # decisions touching this capability's routing/ownership mechanism
  excluded:
    - <raw repository files>
    - <other capabilities' cutover records>
```

Resolve `boundary.strategy.migration_mode` first — it decides which stages apply:

| `migration_mode` | Shadow | Switch | Observe |
| --- | --- | --- | --- |
| `shadow-then-switch` | required, single pass, PASS gates Switch | required | required |
| `direct-switch` | skipped (still verify preconditions in §3) | required | required |
| `parallel-run` | continuous comparison instead of a single pass — same report shape as §2, run for the full parallel-run window before Switch is drafted | required | required |

## 2. Shadow

**Purpose:** prove the modern implementation produces the same business-level observation as
legacy on real production input, with zero side effects, before any ownership moves.

- **No side effects, verified not assumed.** Two checks, both evidenced: (a) a static check that
  the modern path's write/send/mutate operations are disabled or routed to a no-op in shadow mode
  (feature flag, dry-run switch, or a stub adapter), and (b) a runtime check that no rows, messages,
  or calls were actually produced during the run. Either check failing is a harness defect — fix
  it before shadow counts toward a PASS.
- **Comparison is business-level, never raw rows** (`DESIGN-BRIEF.md` §3): same input + same
  seeded state → same business-level observation. Audit columns, generated GUIDs, and timestamps
  may legitimately differ — exclude them from the diff, don't flag them.
- **Window/sample size is derived, not fixed.** Base it on `boundary.risk.level`: `critical`/`high`
  → longer window and larger sample before drawing a verdict; `low` → shorter is acceptable.
  Record the chosen window and the risk-based rationale as an INFERENCE, never as a bare number
  with no justification.
- **Discrepancy classification** — every mismatch is logged with both observations cited, then
  classified:
  - legitimate difference (excluded field) → not a discrepancy, don't log as one.
  - intentional preserved-bug divergence not yet ported to modern → **blocks** switch; route to
    `bmf-implement` as a defect.
  - unexplained → `UNKNOWN-...`, blocks switch until resolved (`epistemics.md` §4).
- **Report fields:**
  ```yaml
  id: ART-CUTOVER-<seq>
  type: cutover-shadow-report
  capability: CAP-014
  boundary: BND-0xx
  window: { start, end }
  sample_count: <n>
  comparison_method: <business-level fields compared>
  side_effect_check: { method, result: none-observed | violation-found }
  discrepancies:
    - { input_ref, legacy_observation, modern_observation, classification, evidence: [EVID-...] }
  pass_rate: <n>
  verdict: PASS | FAIL
  evidence: [EVID-...]
  ```
- **Registration:** `ART-CUTOVER-<seq>`, `type: cutover-shadow-report`, lifecycle
  `DRAFT → REVIEW → VALIDATED`. No human-approval gate at this stage — Shadow is diagnostic; Switch
  is where approval lives.
- **Exit:** `verdict: PASS` (zero unresolved blocking discrepancies) unblocks §3.

## 3. Switch

**Purpose:** transfer ownership from legacy to modern, only once every precondition is evidenced
and a human has explicitly signed off — and only through the mechanism the SWITCH story already
built and tested.

### 3.1 Preconditions (all evidenced before a switch record is even drafted)

1. Shadow `verdict: PASS`, or `migration_mode: direct-switch` with the boundary explicitly
   documenting why shadow was skipped.
2. **Duplicate-execution protection verified** (`guardrails.md` §7, binding, checked here, not
   assumed): cite the evidence that the modern implementation has an idempotency key, job claim,
   or distributed lock in place, **and**, wherever legacy and modern could process the same
   workload concurrently during any overlap window, that legacy is protected against
   double-processing too (a shared claim table, a mutual idempotency check, or a hard cutover with
   provably zero overlap). If this cannot be evidenced, stop — do not draft the switch record;
   report `RECOVERY` naming exactly what protection is missing.
3. **Rollback mechanism verified**, not merely described: the flag flip / router-rule revert /
   ownership-release has been rehearsed (in a lower environment or via a documented dry run) and
   the evidence is cited.
4. The owning wave's `MILESTONE` record is `CLOSED`.
5. No unresolved `DEC-...` blocks this capability's switch.

### 3.2 Switch record and human approval

```yaml
id: ART-CUTOVER-<seq>
type: cutover-switch-record
capability: CAP-014
inputs: [ART-CUTOVER-<shadow-seq>, ART-STORY-..., ART-BND-...]
mechanism: { kind: router-rule | feature-flag | job-ownership-claim, location: <config ref> }
preconditions_verified:
  - { check: duplicate-execution-protection, evidence: [EVID-...] }
  - { check: rollback-verified, evidence: [EVID-...] }
rollback: { mechanism: <same as verified above>, verified_at, evidence: [EVID-...] }
approval: { approver: null, approved_at: null }   # populated only by the human, never by an agent
status: DRAFT
```

Flow: `DRAFT` (all §3.1 preconditions evidenced) → `REVIEW` (the record's `SUMMARY` is presented
to the human approver — capability, mechanism, rollback, preconditions) → the human's explicit
approval (name/handle + timestamp) is recorded → `APPROVED`. Only after `APPROVED` does the actual
ownership-transfer action execute, using the mechanism the SWITCH story already built; record the
execution timestamp and evidence (config diff, deployment log ref) in the same record. The
registry `status` field stays `APPROVED` — `artifact-protocol.md`'s five-state lifecycle has no
"executed" state; the content's `approval`/execution fields carry that distinction.

**Never delegate the approval step to a subagent.** `bmf-cutover` presents the record and waits
for the actual human's explicit sign-off; it does not fabricate, infer, or assume approval, and it
never treats a prior approval (of this or any other capability's switch) as covering this one.

**Never combine Switch with Observe in one delegated task** — Observe only starts once Switch is
`APPROVED` and executed, mirroring the story-level rule that Shadow and Switch are never combined
(`bmf-plan/references/stories.md` §2).

## 4. Observe

**Purpose:** confirm the switch held in production, using rollback triggers named *before* the
window opens — never chosen after looking at the data.

- **Window length** is derived from `boundary.risk.level`, same discipline as §2: `critical`/`high`
  → longer window; `low` → shorter is acceptable. Document the choice and its rationale
  (INFERENCE, evidenced by the risk score) before the window starts.
- **Rollback triggers** — named, measurable thresholds, each citing its metric source: e.g.
  business-level error rate exceeding a stated delta over the legacy baseline, a data
  reconciliation mismatch, an SLA breach, an integration failure-rate threshold, or a manual
  escalation channel. Each trigger maps to the rollback mechanism verified in §3.1.
- **Monitoring** is pulled from evidence (logs/telemetry/dashboards the story's observability DoD
  item already wired up) — never "feels fine" with no source cited.
- **If a trigger fires:** execute the already-verified rollback mechanism immediately — reversing
  needs no new human approval; it was pre-approved as a precondition of the switch itself. Record:
  ```yaml
  rollback_event: { trigger, fired_at, evidence: [EVID-...], rollback_executed_at, rollback_evidence: [EVID-...] }
  verdict: ROLLED-BACK
  ```
  Findings route back to `bmf-implement` citing the failure. A later cutover attempt starts a new
  Shadow/Switch cycle with new `ART-CUTOVER-...` ids — never reuse or mutate the rolled-back ones.
- **If the window completes with no trigger fired:** `verdict: PASS`. This becomes the required
  "validated in production, observation expired" input to `bmf-retire`'s `RETIREMENT` gate.
- **Report fields:**
  ```yaml
  id: ART-CUTOVER-<seq>
  type: cutover-observation-report
  capability: CAP-014
  inputs: [ART-CUTOVER-<switch-seq>]
  window: { start, end, duration }
  triggers: [{ description, threshold, evidence_source, status: not-fired | fired }]
  verdict: PASS | ROLLED-BACK
  evidence: [EVID-...]
  ```
- **Registration:** `ART-CUTOVER-<seq>`, `type: cutover-observation-report`, lifecycle
  `DRAFT` (during the window) `→ VALIDATED` once the window closes — a `ROLLED-BACK` verdict is
  still a true, validated historical record, not a failed artifact.

## 5. Delegation

- `shadow-comparison-analyst` — `PARALLEL_SAFE` across sample batches; produces discrepancy
  findings only, never a verdict (the verdict synthesis step is `SEQUENTIAL`).
- `precondition-verification-analyst` — `SEQUENTIAL` gatekeeper before a switch record is drafted;
  must complete in full, partial verification never unblocks drafting.
- `observation-analyst` — `PARALLEL_SAFE` across independent metric sources during the window;
  verdict synthesis is `SEQUENTIAL`.
- The approval step itself (§3.2) is never delegated — it is the human's own action, surfaced in
  chat, not simulated by any agent.

## 6. Registration & output tree

- File: `artifacts/implementation/cutover-<capability-id>.md` — one file per capability, sections
  appended per stage (`## Shadow`, `## Switch`, `## Observe`).
- Registry entries for all `ART-CUTOVER-...` ids created, `producer.workflow: bmf-cutover`,
  `inputs` chaining shadow → switch → observe.
- No `.model/*.json` mirror is required for cutover records themselves (they are not scheduler
  input); update `.model/backlog.json`'s SWITCH/OBSERVE story `status` (`ready` → `done`) once
  executed/`PASS` so `bmf-retire` and burn-up reporting see it.
- Update `manifest.json` with the capability's cutover stage reached, for resumability.
