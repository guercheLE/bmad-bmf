# Wave Validation Suite (VALIDATE)

Runs the wave validation suite against a completed wave's epics/stories/tasks, produces
`check_results` that feed the milestone record, and evaluates the **VALIDATION** gate
(`gate.schema.json`, `gate: VALIDATION`). Strictly read-only on source/config/DB
(`guardrails.md` §1) — activities execute build/test/Testcontainers commands and rehearse
rollback in an isolated environment, never against production, never mutating tracked source.

## 1. Precondition

`IMPLEMENTATION` gate for this wave exists with `status: PASS` or acknowledged `CONCERNS`
(verified in `SKILL.md` step 2). If re-entered via `--recheck`, the prior VALIDATION gate for
this wave must already exist — this run only re-executes the named activities and re-issues the
gate.

## 2. Scope resolution

Read `.model/backlog.json`, filter to items with `wave == W<NN>`. Read
`04-migration/boundaries.json`, filter to boundaries whose capability has an epic in this wave.
This is the wave's **capability set** — every activity below scopes its context manifest to
exactly this set (`delegation.md` §4: `excluded` names every other wave's items explicitly).

## 3. Activities (dispatch together — `PARALLEL_SAFE`, `delegation.md` §3)

Each activity is delegated with its own context manifest
(`artifact-protocol.md` §5) and returns the structured findings block. None of these delegates
may delegate onward (`delegation.md` §1).

### 3.1 Differential run (always required)
For every capability in scope, execute its golden-master fixtures
(`fixtures/<capability>/{input.json,database.sql,expected.json}`, `DESIGN-BRIEF.md` §3): seed
`database.sql`, run legacy and modern against the same `input.json`, compare business-level
observations only (never raw DB rows — audit columns/GUIDs/timestamps may legitimately differ).
A mismatch is a `FACT` (observed divergence); whether it is a real regression or an
intentionally-changed-and-documented behavior (`DESIGN-BRIEF.md` §2 rule 6) is `INFERENCE` —
cross-check against the capability's behavior classification recorded at CHARACTERIZE. Unclassified
divergence is a blocking finding, not a judgment call made here.

```yaml
context:
  purpose: "Differential validation for {capability} in {wave}"
  required: [ART-BND-<capability>, characterization behavior-classification for {capability},
             fixtures/<capability>/*]
  optional: [prior wave's differential results for regression comparison]
  excluded: [other waves' fixtures, other capabilities outside this wave]
```

### 3.2 Integration tests (Testcontainers) (always required)
Run the capability's integration test suite against real infrastructure matching its
`testing.testcontainers[]` (from the boundary, `boundaries.md` §3): SQL Server, RabbitMQ, Redis,
Azurite, WireMock, SMTP. **Never substitute EF InMemory/SQLite** for behavior-critical DB work
(`DESIGN-BRIEF.md` §3) — a capability whose boundary declared a Testcontainers target but whose
test run used an in-memory substitute is a blocking finding, not a pass.

### 3.3 Data reconciliation (required when any in-scope boundary has `database_objects`)
Compare business-level record counts/aggregates/checksums between legacy and modern data stores
post-run, at the same business-observation granularity as §3.1 — never a raw row diff.
Discrepancies are reported with the reconciliation query and both counts, never just "mismatch".

### 3.4 Performance validation (required when triggered)
Required when any in-scope boundary has `risk.level: critical|high`, or its capability was
flagged `performance-sensitive` at CHARACTERIZE/BOUNDARIES, or the story's acceptance criteria
name a latency/throughput target. Otherwise `not-applicable` — record that explicitly rather than
silently omitting the check. Compare modern latency/throughput against the legacy baseline (or
the documented target); a regression beyond the documented tolerance is a blocking finding.

### 3.5 Security validation (required when triggered)
Required when any in-scope boundary touches authentication/authorization foundations, handles
PII/secrets, or crosses a trust boundary (new external-facing entry point). Otherwise
`not-applicable`, recorded explicitly. Runs whatever the target project's security test tooling
is (SAST/dependency audit/authz test suite) — this skill does not invent a security tool; it
orchestrates and evaluates the pass/fail plus severity of findings.

### 3.6 Rollback-procedure verification (always required)
For every in-scope boundary, rehearse the mechanism recorded in
`04-migration/rollback-strategy.md` (router revert / feature flag / ownership claim release) in
an isolated environment: trigger it, confirm the legacy path resumes serving, confirm no data
loss across the switch-and-revert. A boundary with no rollback mechanism on record is a blocking
finding — DoR already required one (`DESIGN-BRIEF.md` §6); its absence here means DoR was not
actually met.

### 3.7 Deployment verification (always required)
Confirm the wave's build/deployment pipeline produces a deployable artifact and that it starts
and passes health checks in a non-production environment matching the target host from each
boundary's `target` block. This is **not** production cutover — shadow/switch/observe production
ownership transfer is `bmf-cutover`'s job, entered only after this wave's MILESTONE `CLOSED`
(`delegation.md` §2). Deployment verification here only proves the wave's output is deployable,
not that it is live.

## 4. Synthesis (sequential, after all activities return)

1. Collect each activity's structured block into one `check_results` array —
   `{check, status: pass|fail, evidence}` per `milestone.schema.json`, mapping activities to the
   milestone `required_checks` vocabulary:

   | Activity | `required_checks` name |
   | --- | --- |
   | Differential run | `characterization-differential-passing` |
   | Integration tests | `integration-tests-passing` |
   | Data reconciliation | `data-reconciliation-complete` |
   | Performance validation | `performance-validated` |
   | Security validation | `security-validated` |
   | Rollback verification | `rollback-procedure-validated` |
   | Deployment verification | folds into `migration-validation-complete` |
   | (from IMPLEMENTATION gate, carried forward) | `all-epic-tasks-complete`, `automated-tests-passing` |

   `not-applicable` activities (§3.4/§3.5 when not triggered) are recorded as `status: pass` with
   evidence noting the trigger condition was not met — never silently dropped from the array.
2. Persist the full result set under `artifacts/implementation/validation-<wave>.md` (canonical,
   `artifact-protocol.md` §2) plus `artifacts/implementation/validation-<wave>/*` per-activity
   detail if any single activity's output would exceed ~200 lines (`guardrails.md` §6).
3. Any `FACT`-level unclassified divergence (§3.1) or missing rollback mechanism (§3.6) with no
   resolution path becomes an `UNKNOWN-...` (`epistemics.md` §4); high severity blocks the gate
   and, if it blocks dependents beyond this wave, spawns a `SPIKE-...`.

## 5. VALIDATION gate

Evaluate against `gate.schema.json`, `gate: VALIDATION`. `PASS` requires:

- Every activity in §3 ran (or was explicitly recorded `not-applicable` with its trigger
  condition) for every capability in this wave's scope.
- No blocking (unclassified or classified-as-regression) differential mismatch.
- No integration test used an in-memory substitute for a Testcontainers-declared target.
- Every in-scope boundary's rollback mechanism was rehearsed and confirmed reversible with no
  data loss.
- Deployment verification succeeded for the wave's build artifact.

`CONCERNS` when a non-blocking discrepancy exists (e.g. a documented, already-classified
intentional behavior change surfaced by the differential run) — record it and require
`concerns_acknowledged_by`. `FAIL` blocks the milestone transaction from opening
(`SKILL.md` step 3) — persist the gate under `gates/` regardless of outcome.
