# Differential Harness Design

Step 3 of `bmf-characterize`. Read-only (`guardrails.md` §1) — this step **designs** the
differential harness and the shadow-mode plan; it does not run either. Inputs: `CHAR-TARGET-*` +
classification register (`strategy.md`), infra plan (`testcontainers.md`). Output: harness design
under `artifacts/characterization/`, feeding the CHARACTERIZATION gate synthesis in `SKILL.md`.

## Who executes this design, and when

This skill only produces the design. Execution is layered across later phases:

- `bmf-implement` runs the per-task migration dev loop — characterize → implement →
  **differential test** → review → validate — using this harness design against individual
  fixtures.
- `bmf-validate` runs wave-level differential validation across every capability in the wave.
- `bmf-cutover` runs the shadow-mode variant against real production traffic before switching
  ownership.

Designing correctly here means every later phase can execute without re-deriving the comparison
rules.

## Harness architecture

For one fixture scenario (`fixtures/<capability>/<scenario-id>/…`, per `strategy.md` §3):

1. Seed an isolated instance of the scenario's preconditions (Testcontainers recipe,
   `testcontainers.md` §Seeded-scenario determinism recipe) — once for the legacy run, reset,
   once for the modern run, using identical `database.sql` both times.
2. Invoke the **legacy** path with `input.json`; capture the business-level observation
   (`strategy.md` §4) as observation **A**.
3. Reset to the identical seeded precondition (step 1).
4. Invoke the **modern** path with the same `input.json`; capture observation **B**.
5. **Compare** A vs B field-by-field using the business-level observation format — fields
   excluded or tolerance-scoped per `strategy.md` §4 are never diffed as exact matches.
6. Record `PASS | DIVERGENT | ERROR` for the scenario into a differential report artifact
   (aggregated per capability, then per wave for `bmf-validate`).

Legacy and modern runs are sequenced, not concurrent, against one container per the
legacy-process orchestration caveat (`testcontainers.md` §Legacy-process orchestration caveat).

## Comparison semantics

Default is exact match on every field present in the business-level observation. Loosen only
with an explicit, documented rule attached to the specific field/target — never a blanket
"close enough":

- Floating-point/decimal fields: an explicit epsilon tied to the business meaning (e.g. currency
  rounded to the cent), not a generic float tolerance.
- Unordered collections: set/bag comparison instead of positional, only where the target's
  business semantics genuinely don't guarantee order (cite the evidence that shows this).
- Fields inherently non-reproducible (timestamps, generated GUIDs) are excluded at the
  observation-format stage (`strategy.md` §4), not silently skipped at comparison time.

Every loosening rule is recorded next to the `CHAR-TARGET-*` it applies to, so a reviewer can see
why a field isn't exact-matched.

## Divergence handling

A divergence is a finding, not an automatic verdict:

- If the divergence corresponds to a `definite-bug` classification (`strategy.md` §2) whose
  `DEC-CHAR-*` is `DECIDED` with `decided_option` = fix, it is an **approved, documented behavior
  change** — record it as such, `PASS` with a change-note, not a regression.
- If the divergence corresponds to a `definite-bug` classification still
  `BUSINESS_DECISION_REQUIRED`, or to `intentional`/`accidental-but-depended-upon` behavior, it
  is a **regression** — `FAIL`/blocking finding, routed back to the responsible story/task.
- If the divergence doesn't map to any known `CHAR-TARGET-*`, it reveals a characterization gap —
  raise an `UNKNOWN-*` and consider whether `strategy.md`'s target selection needs to expand.

## Golden-master lifecycle

A fixture's `expected.json` is the differential oracle only once it has left `DRAFT`: captured →
sanitized (`strategy.md` §5) → reviewed → `VALIDATED`. The differential harness must refuse to
treat a `DRAFT` fixture as ground truth — a not-yet-reviewed capture can encode the very bug the
migration should fix, or a sanitization artifact, not the real business behavior.

## Shadow mode (critical capabilities)

`DESIGN-BRIEF.md` §3: critical capabilities run shadow mode before cutover. This step designs
the trigger criteria and comparison shape; `bmf-cutover` executes it.

- **Trigger**: a capability is shadow-mode-eligible when its risk score (`epistemics.md` §5,
  same formula used for target selection in `strategy.md` §1) exceeds the program's critical
  threshold, or when it has no adequate fixture coverage for a behavior the classification
  register marks `accidental-but-depended-upon` (too risky to trust a static fixture set alone).
- **Mechanics**: the modern implementation observes real production input in parallel with the
  legacy system, produces **no side effects** (writes suppressed, or routed to an isolated
  sandbox — never real writes from the shadow path), and its output is compared against the
  legacy system's actual production behavior using the same business-level observation format
  and comparison semantics as the fixture-based harness above.
- **Duration/sampling**: record a sampling plan (duration or request-count threshold) per
  capability before promoting to cutover; this is a scheduling/capacity input the plan states as
  a parameter, not a number BMF invents — align with the program's risk tolerance captured during
  scheduling (`DESIGN-BRIEF.md` §14), not hardcoded here.
- **Duplicate-execution safety**: shadow mode reads production input without claiming ownership
  of side effects, so it does not itself require the idempotency/job-claim prerequisite
  `guardrails.md` §7 requires before a modern implementation *shares* a workload with legacy —
  that prerequisite applies at cutover (switch), not at shadow (observe-only).
- **Never executed here**: this planning step names which capabilities qualify and the
  comparison shape; it does not access production, per the read-only/network-authorization rule
  (`guardrails.md` §1) — shadow-mode execution is `bmf-cutover`'s job.

## Output

`artifacts/characterization/{harness-design.md, shadow-mode-plan.md}` — comparison semantics per
target, divergence-handling rules, shadow-mode eligibility list with rationale referencing risk
scores. These feed `SKILL.md`'s synthesis into `reports/testing-strategy.md`,
`.model/characterization.json`, and the CHARACTERIZATION gate.
