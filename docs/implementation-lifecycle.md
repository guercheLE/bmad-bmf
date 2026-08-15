# BMF Implementation Lifecycle

Expands [MODULE-SPECIFICATION.md §22 and §24](MODULE-SPECIFICATION.md); scope is the
program-level `IMPLEMENT → VALIDATE → MILESTONE` wave loop plus the post-wave-loop
`CUTOVER → RETIREMENT` states ([state-machine.md](state-machine.md)). It does not restate the
per-capability lifecycle stage table (DISCOVER…RETIRE) — that's
[backlog-model.md §8](backlog-model.md); this document is the *mechanism* that drives a task or
capability through those stages. Guardrails referenced throughout are the binding rules in
[guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md) — this document does
not repeat them.

## 1. Wave activation checklist

`bmf-readiness` runs this before `bmf-implement` opens IMPLEMENT for wave `Wn` (phase
`WAVE_READY:Wn`, reusing the READINESS gate category):

1. Predecessor wave's milestone is `CLOSED` (`W(n-1)`'s `milestone.state == CLOSED`) — or `n==0`.
2. Every epic assigned to `Wn` satisfies migration DoR (backlog-model.md §9) — no story with an
   unresolved `DEC-*` it depends on, no missing rollback strategy, no missing boundary.
3. `Wn.entry_criteria` (wave.schema.json) are all met — evaluated as a deterministic checklist,
   not re-litigated by the LLM.
4. Foundation ordering holds: no business-capability epic in `Wn` depends on an Enabler not yet
   `done` (DESIGN-BRIEF.md §2 rule 2) — checked here as a final guard even though SCHEDULE
   already enforced it structurally.
5. Resource pool for `Wn` (typed capacity: backend/qa/…) is available per the active scenario
   (`08-planning/scenarios/*.yaml`).
6. Prerequisite infrastructure the wave's boundaries declare (`boundary.prerequisites`, e.g.
   idempotency keys, gateway contracts) is confirmed built, not merely planned.

Any unmet item blocks activation and routes to RECOVERY (unresolved decision → escalate;
missing enabler → re-sequence at SCHEDULE, not silently skip). A clean pass produces a wave
activation record and opens IMPLEMENT.

## 2. The migration dev loop

`migration-dev` runs this loop once per task, inside the active wave, never touching source
outside that task's assigned files (agents.md §9, §10):

```
CHARACTERIZE → IMPLEMENT → DIFFERENTIAL TEST → REVIEW → VALIDATE PARITY → DONE
```

| Step | What happens | Exit condition |
| --- | --- | --- |
| CHARACTERIZE | Confirm or extend golden-master fixtures for the task's slice of behavior (skip if the story's CHARACTERIZE stage already produced them — never re-derive) | Fixtures exist and are versioned in git |
| IMPLEMENT | Build the modern code behind the strangler seam the boundary already defines; **one migration axis only** (DESIGN-BRIEF.md §2 rule 4 — runtime this task, never runtime+ORM+DB together) | Code compiles, unit tests pass |
| DIFFERENTIAL TEST | Run legacy vs. modern against the same fixture, same seeded state | Business-level observations match (§3) |
| REVIEW | Deterministic checks (lint, static analysis, migration-pattern conformance) plus a scoped LLM review against the boundary and DoD — not a full-repo review | No blocking findings |
| VALIDATE PARITY | Re-run differential + any contract tests once review changes land, so the parity claim reflects the code actually shipped, not the pre-review draft | Parity holds on the final diff |
| DONE | Task marked complete; `ART-IMPL` evidence recorded; story rolls up toward its DoD | Evidence persisted, registry updated |

**Why this differs from an ordinary dev loop:**

- The oracle is the **running legacy system**, not a spec or a reviewer's judgment — "correct"
  means "matches legacy observed behavior" (DESIGN-BRIEF.md §3), except where a behavior is
  deliberately reclassified (§2.1).
- Parity is re-validated *after* review, not only before — a review-driven change is exactly the
  kind of edit that silently breaks differential equivalence.
- A legacy-vs-modern mismatch is never resolved by patching the fixture to match modern output —
  it's a defect or a deliberate behavior-change decision (§2.1), never a fixture problem.
- Scope is hard-walled to the task's assigned files; an ordinary loop routinely touches adjacent
  files opportunistically, this one does not (guardrails.md §1: "only within the active wave's
  assigned stories/tasks").

### 2.1 Behavior classification on mismatch

Every differential mismatch is triaged per DESIGN-BRIEF.md §2 rule 6, citing the evidence trail
(epistemics.md §3) that shows which case applies — never resolved from vibes:

- **Intentional** → fixture was right; fix the implementation.
- **Accidental-but-depended-upon** → preserve now; log as `UNKNOWN`/tech-debt for later.
- **Definite bug, no dependency** → fix deliberately, record the change explicitly (never a
  silent divergence), and update the golden master — this requires a recorded decision, not a
  quiet fixture edit.

## 3. Testing integration

The loop's DIFFERENTIAL TEST step and the wave's VALIDATE state draw on the test levels defined
in DESIGN-BRIEF.md §3 (introduction order: characterization → integration/Testcontainers →
contract → differential → E2E). This section is the *wiring*, not a restatement of that list:

| Level | Runs when | What it exercises |
| --- | --- | --- |
| Characterization | CHARACTERIZE step, and once at story creation | Legacy system only, freezes `fixtures/<capability>/{input.json,database.sql,expected.json}` |
| Integration (Testcontainers) | IMPLEMENT step, CI on every task commit | Modern code against **real** infrastructure (SQL Server, RabbitMQ, Redis, Azurite, WireMock, SMTP) — never EF InMemory/SQLite substitutes for behavior-critical DB work |
| Contract | IMPLEMENT step, once both sides exist | Legacy and modern implementations satisfy the same request/response/side-effect contract, independent of internals |
| Differential | DIFFERENTIAL TEST + VALIDATE PARITY steps, and wave VALIDATE | Same input + same seeded state through legacy and modern, business-level observations compared |
| E2E | Wave VALIDATE only (few, expensive) | Full stack, real entry point, smoke-level coverage of the capability's happy paths |

**Business-level observations, never raw DB rows**: a differential comparator asserts on
domain-meaningful output (order total, confirmation state, email sent, event published) —
never on raw table snapshots, because audit columns, generated GUIDs, and timestamps
legitimately differ between the two implementations without indicating a behavior break. A
comparator that diffs whole rows produces false failures on every run and gets disabled by
frustrated engineers, which defeats the oracle. Golden masters therefore encode *expected
business observations*, not `SELECT *` output.

**Golden masters are canonical fixtures**, versioned in git exactly as DESIGN-BRIEF.md §3
specifies; they are read-only inputs to this lifecycle, not artifacts this document's phases
produce — CHARACTERIZE (backlog stage) is where they're authored, this document only consumes
and re-runs them.

## 4. Shadow mode

Required before SWITCH for capabilities the boundary marks `migration_mode:
shadow-then-switch` (boundary.schema.json), and mandatory for `risk.level: critical` per
DESIGN-BRIEF.md §3.

```
production request ──► legacy path ──► response returned to caller (unchanged)
                    └─► modern path (shadow) ──► result compared, never returned, no side effects
```

Mechanics:

- The legacy path remains the **only** path with observable side effects (DB writes, outbound
  calls, emails). The modern path executes against the same input but its writes are either
  routed to an isolated shadow store or executed inside a transaction that is always rolled
  back — never committed against production state.
- Comparison is business-level (§3), asynchronous, and does not block the caller's response time.
- Discrepancies are logged as differential failures against real production input, feeding back
  into CHARACTERIZE (an uncharacterized edge case the fixtures didn't cover) rather than
  blocking the request.
- A capability exits shadow mode only when its discrepancy rate over the observation window is
  zero, or every discrepancy has been triaged per §2.1 — a VALIDATE-state check, not a
  subjective call.

### 4.1 Duplicate-execution protection

Running both paths against the same input is a duplicate-execution risk the moment the modern
path is anything other than provably side-effect-free. Guardrails.md §7 makes this a
**prerequisite**, not a nice-to-have, before a modern implementation shares a workload with a
legacy service. Mechanisms, chosen per workload:

- **Idempotency keys**: every write carries a caller- or system-generated key; a second attempt
  with the same key is a no-op, not a duplicate.
- **Job claims / ownership**: for scheduled or queue-driven workloads, exactly one of
  {legacy, modern} holds the claim on a given job/message at a time (claim record with owner +
  lease, same lease/timeout pattern as artifact locks — concurrency.md §6 rule 7 — applied to
  workload ownership rather than artifact edits).
- **Distributed locks**: for workloads without a natural idempotency key, a lock scoped to the
  business entity (e.g. `order:12345`) serializes legacy and modern attempts.

During shadow mode specifically, the modern path's writes are suppressed or rolled back (§4)
rather than relying solely on idempotency — shadow-mode code is by definition less
battle-tested than the path it shadows. After SWITCH only one path executes per request by
design, so idempotency/claims become the sole protection — but they stay in place through
OBSERVE, since a rollback (§6) can re-activate the legacy path while in-flight modern work is
still settling.

## 5. Wave validation and the milestone transaction

`bmf-validate` runs VALIDATE for a completed wave, then the MILESTONE transaction. Validation
activities are `PARALLEL_SAFE` (skills.md `bmf-validate`); the milestone decision itself is
sequential and exclusive-locked (artifact-protocol.md §6 rule 11).

```
VALIDATE (parallel)                              MILESTONE (sequential, locked)
┌─────────────────────────────┐                  ┌───────────────────────────┐
│ differential-validator       │──┐               │ OPEN                       │
│ integration-validator        │  │──► check_results ──►│ VALIDATING            │
│ data-reconciliation-validator│  │               │ PASS | FAIL                │
│ rollback-validator           │──┘               │ CLOSED (only on PASS)     │
└─────────────────────────────┘                  └───────────────────────────┘
```

`milestone.required_checks` (milestone.schema.json) drives what must pass before `CLOSED`:
`all-epic-tasks-complete`, `automated-tests-passing`, `characterization-differential-passing`,
`integration-tests-passing`, `migration-validation-complete`, `observability-validated`,
`rollback-procedure-validated`, `production-deployment-complete`,
`post-deployment-verification-complete`, `legacy-functionality-retired-or-disabled`,
`no-blocking-defects`, `data-reconciliation-complete`, `performance-validated`,
`security-validated`. Not every wave requires every check — a wave with no data-migrating epic
skips `data-reconciliation-complete` — but the ones a wave's epics trigger are non-negotiable.

- **Rollback validator** doesn't just check a rollback procedure is *documented* — DoD requires
  it *exercised* (backlog-model.md §9): confirms a rollback was actually performed against a
  non-production environment for at least one story in the wave carrying meaningful rollback risk.
- A `FAIL` on any required check keeps the milestone `OPEN`/`VALIDATING` and routes to
  RECOVERY; unlike a gate, a milestone is binary (`PASS|FAIL`) — only the *gate* wrapping it
  (MILESTONE category) can carry `CONCERNS` with recorded acknowledgment (guardrails.md §8).
- Only `CLOSED` activates `WAVE_READY` for `W(n+1)`: `bmf-readiness` checks predecessor
  `milestone.state` directly (§1).

## 6. Cutover: shadow → switch → observe

`bmf-cutover` runs this per capability once its wave's milestone is `CLOSED` (skills.md
`bmf-cutover`). It has no dedicated gate of its own — its records are required evidence the
RETIREMENT gate later checks.

```
SHADOW ──(zero unexplained discrepancies)──► SWITCH ──► OBSERVE ──(clean window)──► done
   │                                            │             │
   └── boundary.migration_mode ==               │             └── rollback stays live;
       shadow-then-switch or risk:critical      │                 legacy path untouched,
                                                 │                 only unrouted
                                                 └── strangler route flips ownership
                                                     from legacy to modern (routing /
                                                     scheduling-ownership / capability
                                                     mode per boundary.strategy)
```

- **SHADOW**: as in §4; capabilities with `migration_mode: direct-switch` and non-critical risk
  may skip straight to SWITCH (boundary.schema.json permits this explicitly).
- **SWITCH**: the strangler seam's routing decision changes — a web route, a job's ownership
  claim, or a capability-level flag, matching `boundary.strategy.strangler_mode`
  (DESIGN-BRIEF.md §2 rule 1). Human-approved (MODULE-SPECIFICATION.md §26): the switch is recorded as
  an ownership-transfer artifact with the approver.
- **OBSERVE**: a window (duration set per capability risk, not fixed program-wide) during which
  the legacy path is **not yet disabled**, only unrouted. Duplicate-execution protection (§4.1)
  stays active — a rollback can re-route traffic back to legacy at any point without corruption.
- **Rollback window**: reversibility is the point of keeping legacy live through OBSERVE — a
  rollback is "flip the route back", not "redeploy legacy code". The window closes (RETIRE
  becomes eligible) only once the observation period passes with no discrepancy requiring
  rollback; a rollback event resets OBSERVE, it does not fail the capability.

## 7. Legacy retirement sequences

`bmf-retire` executes the generic Retirement Plan sequence (backlog-model.md §10:
`switch → observe → disable → remove references → delete`) once OBSERVE closes clean. `switch`
and `observe` were already performed by `bmf-cutover` (§6) and are not repeated — `bmf-retire`
starts at `disable`. The two sequences below are the .NET pack's concretization of `disable →
remove references → delete` for the component types the pack targets most often
(`bmf-pack-dotnet`, skills.md); other packs define their own concretizations of the same three
generic steps.

### 7.1 WebForms page

```
disable            │ route/redirect at IIS or the strangler gateway now returns the modern
                    │ handler for this URL; .aspx page is unreachable but still on disk
                    ▼
remove references   │ delete links/menu entries pointing at the .aspx page; remove its
                    │ entry from web.config (<location>, <compilation>, handler mappings);
                    │ strip any code-behind calls into it from still-active pages
                    ▼
delete              │ remove .aspx/.aspx.cs/.aspx.designer.cs and any page-specific
                    │ .ascx controls with no other referrer; delete associated resources
                    │ (.resx) if page-exclusive
```

### 7.2 Windows Service

```
disable             │ scheduler/job-claim ownership (§4.1) already moved to the modern
                    │ worker during SWITCH; here the legacy service's entry point is
                    │ disabled — ServiceBase.OnStart short-circuited or the service set
                    │ to Manual/Disabled start type — so it can no longer claim work even
                    │ if started accidentally
                    ▼
remove references   │ remove the service from install scripts, deployment manifests, and
                    │ monitoring/alerting configuration; remove any other component's
                    │ direct calls into the service's assembly
                    ▼
delete              │ uninstall the service (sc delete / installer removal), delete the
                    │ project/assembly and its Windows Service host project once nothing
                    │ else in the solution references it
```

Both sequences leave `remove references` as a distinct step from `delete` deliberately: a
component can be fully disabled and unlinked while a decommission window elapses, without yet
being irreversible. The RETIREMENT gate (`bmf-retire`) checks every legacy component the
Boundary's `legacy` block enumerated has reached `delete`, and that the backlog validator's
orphan check (DESIGN-BRIEF.md §11) finds nothing left dangling.

## 8. Cross-references

- Per-capability lifecycle stages this loop executes within: [backlog-model.md §8](backlog-model.md).
- Program-level states IMPLEMENT/VALIDATE/MILESTONE/CUTOVER/RETIREMENT: [state-machine.md](state-machine.md).
- Migration dev loop role, write-authority scope: [agents.md §9-10](agents.md).
- Gate categories IMPLEMENTATION/VALIDATION/MILESTONE/RETIREMENT: `gate.schema.json`.
- Concurrency rules governing milestone transactions and job-claim locking: [concurrency.md](concurrency.md).
- Guardrail rules referenced throughout: [guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md).
