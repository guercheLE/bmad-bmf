# BMF Gates

Concrete pass-criteria per gate, feeding `./schemas/gate.schema.json`. Every gate artifact is
written to `{bmf_output_folder}/gates/<GATE>-<seq>.json` and registered
(`./shared/artifact-protocol.md` §2, type `gate-result`). This file gives checklists; it does
not restate the schema or the concurrency rules — see `./shared/artifact-protocol.md` and
`./shared/guardrails.md` §8.

## How to use this file

For the gate named in `state-machine.md`'s "Exit gate": run the checklist, decide
`PASS | CONCERNS | FAIL`, populate `findings` / `blocking_findings` / `warnings` / `evidence` /
`approved_artifacts`, write the gate JSON, then return the artifact reference to the orchestrator
loop. A checklist item that fails and has no mitigating evidence becomes a `blocking_findings`
entry and forces at minimum `CONCERNS`; two or more blocking findings, or one that violates a
guardrail (`./shared/guardrails.md`), force `FAIL`.

## 1. RECON
Pass criteria:
- [ ] Every analyst brief that ran returned FACT-labeled findings with `EVID-*` provenance
      (`./shared/epistemics.md` §1) — no INFERENCE presented as FACT.
- [ ] `.model/system.json` has non-empty entry-point, data-access, and integration sections, or
      an explicit `INFERENCE: not present in this codebase` with evidence of the absence check.
- [ ] Every connection string / credential / secret found is redacted in artifacts
      (`./shared/guardrails.md` §2) — spot-check `artifacts/recon/*` for leaked values.
- [ ] No source/config file was modified during recon (`git status --porcelain` diff at phase
      start vs end is empty).
Blocking-finding examples: a secret value appears verbatim in an artifact; an analyst returned a
RECOMMENDATION with no cited evidence; recon touched a file outside `bmf_output_folder`.

## 2. CHARACTERIZATION
Pass criteria:
- [ ] Every capability-critical behavior area has a characterization strategy (fixture plan,
      Testcontainers target, or explicit rationale for E2E-only).
- [ ] Behaviors are classified intentional / accidental-but-depended-upon / definite-bug
      (DESIGN-BRIEF §2.6) — an unclassified "just preserve everything" plan is a blocking finding.
- [ ] No plan substitutes EF InMemory/SQLite for behavior-critical DB characterization
      (DESIGN-BRIEF §3).
Blocking-finding examples: a payment or auth-critical capability has no characterization
strategy at all; a fixture plan captures raw DB rows instead of business-level observations.

## 3. STRATEGY
Pass criteria:
- [ ] Every capability in `capabilities.json` has an assigned strangler mode (routing /
      scheduling-ownership / capability-primary) with rationale.
- [ ] The capability map partitions the system — no orphan module unaccounted for (or an
      explicit `UNKNOWN-*` registered for it).
- [ ] No capability is defined at file/layer/project granularity (DESIGN-BRIEF §2.1).
Blocking-finding examples: a "capability" is literally a `.csproj`; a capability's strangler
mode is unassigned; duplicate-execution risk for a service capability is undiscussed.

## 4. ARCHITECTURE
Pass criteria:
- [ ] Target and transitional architecture both documented (not target-only — the transitional
      state is what strangler execution actually runs against).
- [ ] Frontend framework, scheduler/worker technology, and database engine changes are **not**
      prescribed as a single answer — each is either unaffected or has a `DEC-*` entry with
      `status: HUMAN_DECISION_REQUIRED`/`ARCHITECTURAL_DECISION_REQUIRED` and ≥2 evaluated
      options (`./schemas/decision.schema.json`, `./shared/guardrails.md` §3).
- [ ] Each `DEC-*` cites evidence for its options, not just architect opinion.
- [ ] Service workloads are classified (SCHEDULED/EVENT-DRIVEN/QUEUE-DRIVEN/POLLING/
      LONG-RUNNING/WORKFLOW/STARTUP-SHUTDOWN/HOUSEKEEPING) with candidate mechanisms as options,
      not a forced choice.
Blocking-finding examples: architecture.md states "we will use React" with no `DEC-*`; a
workload's mechanism is asserted rather than offered as options.

## 5. BOUNDARY
Pass criteria:
- [ ] Every `boundary.json` entry (`./schemas/boundary.schema.json`) maps to exactly one
      capability and does not cross a capability seam.
- [ ] Every boundary has a rollback description.
- [ ] A boundary that depends on an unresolved `DEC-*` is flagged, not silently assumed resolved.
Blocking-finding examples: a boundary spans two capabilities; a boundary has no rollback field;
a boundary assumes a frontend framework that is still `HUMAN_DECISION_REQUIRED`.

## 6. BACKLOG
Pass criteria:
- [ ] Wave 0 exists and contains only Enablers/foundation items (`foundation: true`) — logging,
      telemetry, config, auth foundations, error handling, adapters, CI/CD, test harness,
      strangler routing, idempotency, correlation IDs (DESIGN-BRIEF §2.2).
- [ ] No business-capability epic is schedulable before its required foundation enabler(s)
      complete (checked via `depends_on`, not `sequence`).
- [ ] Every epic maps to a real business capability or a genuine foundation — reject
      "convert all .csproj"-shaped epics.
- [ ] Every story has: acceptance criteria, rollback strategy field populated, and either
      `evidence` refs or an `UNKNOWN-*` if evidence is thin.
- [ ] Every legacy component slated for replacement has a corresponding Retirement Plan item.
- [ ] Migration Slice artifact exists per capability (legacy entry points/services/db/
      integrations, target host/feature, strategy, testing requirements, risk, dependencies).
Blocking-finding examples: a business epic has no `depends_on` edge to its foundation enabler; a
story has no rollback strategy; a legacy component has no retirement item anywhere in the
backlog.

## 7. DEPENDENCY
Pass criteria:
- [ ] No cycles in the DAG.
- [ ] No backward dependency (`wave(A) ≤ wave(B)` for every A→B edge; rejected, not repaired).
- [ ] No epic split across waves (an epic's tasks all resolve to the epic's single `wave`).
- [ ] `dependency_rank` (if present) was computed after DAG construction, never used as an input
      to it.
- [ ] `sequence` and `depends_on` are not conflated (sequence is human ordering only).
Blocking-finding examples: EPIC-004 has tasks assigned to both W1 and W2; a HARD dependency edge
points from a W3 item to a W1 item; a cycle A→B→A exists.

## 8. SCHEDULE
Pass criteria:
- [ ] `schedule.json` was produced by `bmf-schedule.mjs` (deterministic), not asserted by the LLM.
- [ ] No resource type is over-allocated beyond `08-planning/team-capacity.yaml` in any wave.
- [ ] No avoidable serialization: independent siblings (epics in a wave, tasks in an epic) are
      not artificially chained.
- [ ] No idle-resource-while-ready-work-exists window on the critical path.
- [ ] Critical path is internally consistent (no item shown both on and off the critical path).
Blocking-finding examples: two independent epics in the same wave scheduled sequentially with no
dependency edge justifying it; a `backend` resource shows 6 concurrent assignments against a
capacity of 4.

## 9. READINESS
Pass criteria (program-scoped at `state-machine.md` §2.10; reused per-wave at §2.11 with the
same checklist scoped to the wave):
- [ ] All Wave 0 enablers are `ready` or `done` before any wave-1+ business epic may start.
- [ ] Every `DEC-*` blocking an item in the wave about to open is either `DECIDED` or explicitly
      deferred with recorded risk acceptance.
- [ ] Rollback strategy and observability requirements are specified for every story in the
      wave about to open.
- [ ] (Per-wave only) predecessor wave's MILESTONE state is `CLOSED`.
Blocking-finding examples: a `DEC-*` blocking WAVE-2 stories is still `HUMAN_DECISION_REQUIRED`
with no deferral recorded; WAVE_READY is evaluated for W2 while W1's milestone is still `OPEN`.

## 10. IMPLEMENTATION
Pass criteria:
- [ ] Every task closed in this wave passed the migration dev loop's differential test step, not
      just unit tests.
- [ ] Any task that shares a workload with a legacy service has duplicate-execution protection
      (idempotency/job-claim/lock) verified before being marked done
      (`./shared/guardrails.md` §7).
- [ ] Only files within the active wave's stories/tasks changed (`git status --porcelain` diff
      scoped-check).
Blocking-finding examples: a story marked done has no differential-test evidence; a
service-strangling task has no idempotency mechanism; a file outside the wave's declared scope
was modified.

## 11. VALIDATION
Pass criteria:
- [ ] Differential tests compare business-level observations, never raw DB rows (audit columns/
      GUIDs/timestamps excluded per DESIGN-BRIEF §3).
- [ ] Integration tests ran against real infrastructure (Testcontainers), not in-memory
      substitutes, for behavior-critical DB/queue/cache paths.
- [ ] Data reconciliation performed where the wave touched persisted state.
- [ ] Rollback procedure rehearsed, not just documented.
- [ ] Critical capabilities in this wave ran shadow mode before this gate closes.
Blocking-finding examples: a differential comparison diffs raw `UpdatedAt` timestamps and calls
it a failure; a critical capability skipped shadow mode; rollback is a paragraph of prose with no
executed rehearsal evidence.

## 12. MILESTONE
This is a **transaction**, not a checklist-only gate — see `./schemas/milestone.schema.json`.

State machine: `OPEN → VALIDATING → PASS|FAIL → CLOSED`.

- **OPEN**: created the moment VALIDATION gate is evaluated (PASS or CONCERNS) for the wave.
- **VALIDATING**: all `required_checks` are being evaluated; validation activity itself may run
  in parallel (differential, integration, reconciliation, rollback rehearsal, observability, perf,
  security can proceed concurrently) — but the milestone *decision* below is sequential.
- **PASS**: every `required_checks` entry has `check_results[].status: "pass"` with evidence.
  **FAIL**: any required check is `fail`, or `pending` past the wave's validation deadline.
- **CLOSED**: recorded after PASS or FAIL; only a `CLOSED` record with `state: PASS` activates
  the next wave's `WAVE_READY`. A `CLOSED` record with `state: FAIL` keeps the program in
  RECOVERY for that wave — remediation tasks reopen IMPLEMENT for just the failing scope.

Rules:
- Never hold the milestone lock while an LLM call is in flight (concurrency rule 8) — resolve
  all `check_results` first, then acquire the lock only to flip `OPEN/VALIDATING → PASS|FAIL →
  CLOSED` and write the record atomically.
- No wave may "helpfully" start before the prior wave's milestone is `CLOSED`, even absent a
  functional dependency (`./shared/guardrails.md` §8) — wave ordering is a program control.
- `decided_by` is populated when the module's `bmf_wave_milestones` config is `mandatory` and a
  human approver is configured; otherwise the orchestrator itself may close on all-checks-pass.

Blocking-finding examples (force FAIL, not CONCERNS): `legacy-functionality-retired-or-disabled`
is `pass` but a later grep still finds live traffic hitting the legacy path; a required check is
still `pending` and the wave's validation window elapsed.

## 13. RETIREMENT
Pass criteria (capability-scoped):
- [ ] Legacy component(s) for this capability were switched, observed, then disabled — not
      deleted before the observation window closed.
- [ ] All references to the legacy component (routes, DI registrations, config, docs) are
      removed, verified by search, not assumed.
- [ ] Cutover records for this capability show a clean observation window (no unresolved
      regression).
- [ ] Legacy code deletion is the last step, after disable + reference removal are both verified.
Blocking-finding examples: a controller route still points at the legacy handler after
"retirement"; the legacy service assembly was deleted before its observation window closed.

## CONCERNS acknowledgment

A gate with `status: CONCERNS` is not blocked automatically, but it may not silently proceed:

1. The evaluating skill writes the gate JSON with `status: "CONCERNS"` and populates `findings`/
   `warnings` (not `blocking_findings` — those force FAIL).
2. The orchestrator surfaces the concern(s) to the user in chat with the specific finding text.
3. On explicit user acknowledgment (or a configured auto-acknowledge policy the user has set),
   record the acknowledger in `concerns_acknowledged_by` and rewrite the gate record (new
   version — canonical artifacts are immutable, per `./shared/artifact-protocol.md` §2 lifecycle
   rather than mutating the DRAFT in place once committed).
4. Absent acknowledgment, treat as FAIL and enter RECOVERY (`state-machine.md` §4) —
   `escalate` is the typical action for an unacknowledged CONCERNS.
