# Gate Model

Thirteen gates control every phase transition in the [state machine](state-machine.md)
(DESIGN-BRIEF.md §5). Each evaluation persists one
[`gate.schema.json`](../skills/bmf-orchestrator/references/schemas/gate.schema.json) artifact:
`status: PASS | CONCERNS | FAIL` plus `findings` / `blocking_findings` / `warnings` / `evidence`
/ `approved_artifacts`. FAIL blocks the transition outright. CONCERNS lets it proceed only once
`concerns_acknowledged_by` is recorded — CONCERNS acknowledgment is always a human approval
(MODULE-SPECIFICATION.md §26), never an autonomous orchestrator decision; this document only adds *which*
role typically signs off each gate. Gate integrity, the read-only boundary, and evidence
discipline are specified once in
[guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md) and
[epistemics.md](../skills/bmf-orchestrator/references/shared/epistemics.md) — not restated here.

| # | Gate | State-machine phase(s) | Producing skill | Blocks entry into |
|---|------|------------------------|------------------|--------------------|
| 1 | RECON | DISCOVER, ANALYZE | `bmf-recon` | CHARACTERIZE |
| 2 | CHARACTERIZATION | CHARACTERIZE | `bmf-characterize` | STRATEGIZE |
| 3 | STRATEGY | STRATEGIZE | `bmf-strategy` | ARCHITECT |
| 4 | ARCHITECTURE | ARCHITECT | `bmf-architect` | BOUNDARIES |
| 5 | BOUNDARY | BOUNDARIES | `bmf-strategy` (boundary sub-workflow) | PLAN |
| 6 | BACKLOG | PLAN | `bmf-plan` | DEPENDENCIES |
| 7 | DEPENDENCY | DEPENDENCIES | `bmf-dependencies` | SCHEDULE |
| 8 | SCHEDULE | SCHEDULE | `bmf-schedule` | READINESS |
| 9 | READINESS | READINESS | `bmf-readiness` | WAVE_READY → IMPLEMENT |
| 10 | IMPLEMENTATION | IMPLEMENT (per task/epic) | `bmf-implement` | VALIDATE |
| 11 | VALIDATION | VALIDATE | `bmf-validate` | MILESTONE |
| 12 | MILESTONE | MILESTONE (wave barrier) | `bmf-validate` | next wave's WAVE_READY, or CUTOVER on the last wave |
| 13 | RETIREMENT | RETIREMENT | `bmf-retire` | program completion |

CUTOVER has no standalone gate: individual cutover switches are human-approved
(MODULE-SPECIFICATION.md §26) and feed the MILESTONE gate's `production-deployment-complete` /
`post-deployment-verification-complete` checks (§12).

---

## 1. RECON — protects a complete, evidenced inventory of the legacy estate

**Pass criteria**
- [ ] Projects/solutions/assemblies enumerated by deterministic tooling (DESIGN-BRIEF.md §10), not sampled
- [ ] Entry points cataloged with evidence refs (HTTP routes, WCF/ASMX, Windows Service hosts, jobs, queue consumers)
- [ ] DB objects (tables, views, procs, triggers) and external integrations discovered with evidence
- [ ] Every Evidence-store fact carries file/lines/observed-flag/confidence
- [ ] No secret value in any artifact — location + type + `REDACTED` only
- [ ] `git status --porcelain` unchanged from phase-start baseline; unresolved items registered as Unknowns

**Typical blocking findings**: an entry point missed by recon and found later; a tracked file
modified during "read-only" analysis; a claim with no evidence ref; a secret value left unredacted.

**CONCERNS acknowledged by**: recon/migration lead (e.g. an admin tool of unclear ownership that
doesn't block starting characterization).

## 2. CHARACTERIZATION — protects the legacy system's role as behavioral oracle

**Pass criteria**
- [ ] Every migration-candidate capability has ≥1 characterization fixture, or an explicit Unknown/Spike
- [ ] Fixtures follow `fixtures/<capability>/{input.json,database.sql,expected.json}`
- [ ] Comparisons are business-level observations — never raw DB rows, audit columns, GUIDs, timestamps
- [ ] Every behavior classified intentional / accidental-but-depended-upon / definite-bug-no-dependency (DESIGN-BRIEF.md §2.6)
- [ ] Production-derived fixtures sanitized before commit; high-ambiguity behaviors are Unknowns, not assumptions

**Typical blocking findings**: a capability with zero coverage; a fixture diffing raw DB rows; a
quirk left unclassified; unsanitized production data in a fixture.

**CONCERNS acknowledged by**: characterization/QA lead.

## 3. STRATEGY — protects the capability map and strangler approach

**Pass criteria**
- [ ] Every capability has an assigned strangler mode (routing / scheduling-job-ownership / capability) with rationale, traceable to RECON
- [ ] No invented capabilities (e.g. "convert all .csproj" is not one)
- [ ] Shared/enterprise concerns separated as Foundation-wave candidates, not folded into business capabilities
- [ ] One-axis-of-change respected — no combined runtime+ORM+DB+UI proposal
- [ ] Service workloads classified (SCHEDULED/EVENT-DRIVEN/QUEUE-DRIVEN/POLLING/LONG-RUNNING/WORKFLOW/STARTUP-SHUTDOWN/HOUSEKEEPING) with candidate mechanisms as options, never a forced pick
- [ ] Risk scores computed from the algorithmic factors (criticality × dependencies × integrations × DB coupling × test gap × concurrency × legacy coupling), not asserted

**Typical blocking findings**: a "capability" that's really a layer/file grouping; a single
scheduler technology named as the answer instead of options; a risk score with no factors shown.

**CONCERNS acknowledged by**: architecture/strategy lead.

## 4. ARCHITECTURE — protects evidence-based targets and human ownership of irreversible choices

**Pass criteria**
- [ ] Target options documented per capability/foundation area, with evidence and trade-offs
- [ ] No frontend, scheduler/worker, or database engine prescribed outright — options + Decision
      Register entry (`DEC-xxx`, `HUMAN_DECISION_REQUIRED` / `ARCHITECTURAL_DECISION_REQUIRED`, guardrails.md §3)
- [ ] ADRs exist for decisions actually made; undecided items blocking dependents are flagged in the DAG, not assumed
- [ ] Data/integration/testing architecture addressed (Testcontainers strategy, contract-test approach)

**Typical blocking findings**: architecture doc names "React" outright instead of a Decision
Register entry; a load-bearing decision with no ADR; planning proceeds past an undecided blocker.

**CONCERNS acknowledged by**: architecture/tech lead (Decision Register entries themselves are
always separately human-approved regardless of gate status).

## 5. BOUNDARY — protects complete, non-overlapping migration slice boundaries

**Pass criteria**
- [ ] Every capability has a Migration Slice artifact (legacy entry points/services/db/integrations,
      target architecture/host/feature, strategy, testing requirements, risk, dependencies)
- [ ] Boundaries partition with no gaps/overlaps: every RECON entry point, DB object, integration
      assigned to exactly one slice or explicitly out-of-scope with rationale
- [ ] A rollback approach is identified per boundary (blank is not acceptable)
- [ ] Strangler mode matches the STRATEGY gate's assignment

**Typical blocking findings**: a DB table touched by two slices with no ownership resolution; a
RECON entry point absent from every boundary; a slice with no rollback concept.

**CONCERNS acknowledged by**: architecture/migration lead.

## 6. BACKLOG — protects an executable backlog that actually retires the legacy system

**Pass criteria**
- [ ] Wave 0 exists and contains only Foundation Enablers
- [ ] Every epic is a real business capability or genuine foundation — never a file/layer split
- [ ] Every Ready story satisfies migration DoR (capability, entry points, dependencies, DB deps,
      integrations, characterization strategy, boundary, rollback, acceptance criteria, unresolved decisions)
- [ ] Genuine Unknowns have Spikes, not assumed answers
- [ ] The backlog-completeness validator (below) returns no unresolved detections

### Backlog-completeness validator

Every BACKLOG gate evaluation answers one question, verbatim (DESIGN-BRIEF.md §11 / MODULE-SPECIFICATION.md §23):

> **"If a team executed this backlog exactly as written, would the legacy system actually be retired?"**

It answers by running these detections across the backlog model
([backlog-model.md](backlog-model.md)) and the dependency graph:

| Detection | What it flags |
|---|---|
| Orphan DB deps | A RECON-discovered DB object with no owning story or migration path |
| Jobless service workloads | A STRATEGY workload classification with no chosen or spiked hosting mechanism |
| Integrations without contract tests | An integration epic with no contract-test story |
| Capabilities without characterization | A backlog capability absent from CHARACTERIZATION gate coverage |
| Stories without rollback | A story whose rollback field is empty at Ready |
| Legacy components without retirement items | A legacy component with no Retirement Plan item (switch → observe → disable → remove references → delete) |
| Missing ADRs | A decision the architecture implies but never recorded |
| Assumed frontend | A story that picks a frontend technology instead of citing the Decision Register |

A non-empty detection list is a `blocking_finding`, not a warning — each detection is a way the
program could finish "done" with the legacy system still standing.

**CONCERNS acknowledged by**: program/planning lead.

## 7. DEPENDENCY — protects the DAG structure the scheduler will assign waves against

**Pass criteria**
- [ ] No cycles; no backward dependencies (rejected outright, never silently repaired); no missing deps (every `depends_on` target resolves)
- [ ] Dependency types correctly classified (HARD/SOFT/ORDERING/TECHNICAL/DATA/BUSINESS/ENVIRONMENT/RELEASE/MILESTONE);
      only hard-blocking types constrain scheduling — `PREFERRED_ORDER` never does
- [ ] `sequence` (human ordering) kept separate from `depends_on` (machine semantics)
- [ ] Container-level dependencies expand correctly to leaf-task edges
- [ ] `dependency_rank` computed after the DAG is built, never used as the dependency mechanism itself

**Typical blocking findings**: a cycle between two epics; a `depends_on` pointing at a
nonexistent TASK ID; a backward edge that wasn't rejected; `PREFERRED_ORDER` treated as hard-blocking.

**CONCERNS acknowledged by**: dependency/planning lead.

## 8. SCHEDULE — protects a valid, actually schedulable wave plan

The LLM never invents dates; this gate verifies `bmf-schedule.mjs`'s deterministic output.

**Pass criteria**
- [ ] Every epic atomic to exactly one wave — no epic split across waves
- [ ] Waves strictly sequential, separated by mandatory milestone barriers
- [ ] No business-capability epic scheduled before its required Wave 0 enablers complete
- [ ] Resource capacity not over-allocated (resource-constrained mode); no avoidable serialization
      of independent work; no idle-resource-while-ready-work-exists
- [ ] Critical path internally consistent with the computed schedule; `schedule.json` and Gantt
      (`.mmd`) are generated artifacts, never hand-authored

**Typical blocking findings**: an epic split across waves; a capability epic scheduled while its
Foundation enabler is still unscheduled; resource over-allocation; needless serialization.

**CONCERNS acknowledged by**: program/scheduling lead (schedule changes affecting delivery dates
need explicit sign-off).

## 9. READINESS — protects the WAVE_READY entry check

**Pass criteria**
- [ ] Every wave story still meets migration DoR at wave-start (re-verified for freshness)
- [ ] Decision Register entries blocking wave stories are resolved, or those stories excluded
- [ ] Required Foundation enablers for the wave complete (unless this is Wave 0 itself)
- [ ] Environment/tooling prerequisites available (Testcontainers infra, CI/CD, strangler routing)
- [ ] Duplicate-execution protection in place for any capability the wave will service-strangle (guardrails.md §7)
- [ ] The wave's milestone artifact exists in state `OPEN` with `required_checks` populated

**Typical blocking findings**: an open blocking Unknown on a wave story; strangler routing not
yet deployed; missing idempotency/job-claim protection for a service about to be strangled.

**CONCERNS acknowledged by**: wave/delivery lead.

## 10. IMPLEMENTATION — protects per-task/epic output against the migration Definition of Done

**Pass criteria**
- [ ] Differential tests pass against golden masters; unit/integration (Testcontainers)/contract tests pass
- [ ] Observability wired per Foundation-wave conventions (logging, telemetry, correlation IDs)
- [ ] Code review completed; rollback verified — exercised, not merely documented
- [ ] One-axis-of-change respected — no undeclared additional dimension changed alongside the intended one
- [ ] No source outside the active wave's stories/tasks modified (guardrails.md §1 implementation-phase carve-out)

**Typical blocking findings**: a differential test comparing raw DB rows; ORM and DB schema
changed in the same change (multi-axis violation); rollback documented but never exercised.

**CONCERNS acknowledged by**: implementation/tech lead.

## 11. VALIDATION — protects wave-level readiness evidence ahead of the MILESTONE decision

**Pass criteria**
- [ ] Epic-level differential/integration tests pass at wave scope, not only task scope
- [ ] Data reconciliation complete for capabilities with data migration or dual-write
- [ ] Shadow-mode results reviewed for critical capabilities before any cutover switch
- [ ] Performance and security validated (thresholds met; auth parity with legacy confirmed)
- [ ] The wave is tested as an integrated whole, not only as isolated epics

**Typical blocking findings**: an unreviewed shadow-mode divergence; an unexplained
reconciliation mismatch; an undocumented performance regression against the legacy baseline.

**CONCERNS acknowledged by**: QA/validation lead.

## 12. MILESTONE — protects the wave barrier: the transactional next-wave-activation decision

Mechanics of `OPEN → VALIDATING → PASS|FAIL → CLOSED`, the exclusive lock, and the
recovery/concurrent-attempt cases are specified once in
[concurrency.md §6](concurrency.md#6-milestone-transaction) — not restated here.

**Pass criteria**
- [ ] Every `required_checks` entry ([`milestone.schema.json`](../skills/bmf-orchestrator/references/schemas/milestone.schema.json))
      resolved `pass` in `check_results`, each with evidence refs
- [ ] Cutover switches for the wave's capabilities individually human-approved before `production-deployment-complete` is marked
- [ ] `legacy-functionality-retired-or-disabled` backed by an actually-closed retirement action, not merely asserted
- [ ] `decided_by` recorded when `bmf_wave_milestones: mandatory`
- [ ] `CLOSED` reached only via a fresh `VALIDATING → PASS` cycle — never patched straight from a stale `FAIL`

**Typical blocking findings**: a required check still `pending`; retirement marked pass with no
retirement item actually closed; a `FAIL → CLOSED` attempt without re-entering `VALIDATING`.

**CONCERNS acknowledged by**: the configured human milestone approver (`decided_by`) — used only
when every required check passed but a caveat is worth recording; it never substitutes for a
failed required check, which is FAIL regardless of acknowledgment.

## 13. RETIREMENT — protects the program's actual end state

**Pass criteria**
- [ ] Every legacy component's Retirement Plan item reached all stages: switch → observe → disable → remove references → delete
- [ ] No remaining production traffic or ownership on the legacy path for retired capabilities
- [ ] Legacy code paths physically removed, or disabled with a scheduled and approved removal date
- [ ] Legacy build/deploy pipeline decommissioned only after every capability it served is validated in production and formally retired
- [ ] Retirement deletions individually human-approved (MODULE-SPECIFICATION.md §26)

**Typical blocking findings**: a legacy service still deployed though marked "retired"; a
disabled path with no scheduled removal; legacy DB objects never dropped.

**CONCERNS acknowledged by**: the legacy decommission owner (commonly operations/compliance) —
deletions themselves are always human-approved regardless of gate status.

---

## Cross-references

- Gate/artifact schema fields: [`gate.schema.json`](../skills/bmf-orchestrator/references/schemas/gate.schema.json)
- Milestone transaction schema and state enum: [`milestone.schema.json`](../skills/bmf-orchestrator/references/schemas/milestone.schema.json)
- Milestone transaction mechanics (locks, recovery, concurrent attempts): [concurrency.md §6](concurrency.md#6-milestone-transaction)
- Read-only boundary, secrets handling, human-decision list, gate integrity rule: [guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md)
- Evidence/claim labeling feeding gate findings: [epistemics.md](../skills/bmf-orchestrator/references/shared/epistemics.md)
- Backlog hierarchy, DoR/DoD, Retirement Plan item shape: [backlog-model.md](backlog-model.md)
- Full state machine and RECOVERY routing: [state-machine.md](state-machine.md)
- Scheduler invariants and validator diagnostics referenced by gates 7–8: DESIGN-BRIEF.md §7
