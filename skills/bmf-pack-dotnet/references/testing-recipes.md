# .NET Technology Pack — Testing Recipes

Supports `bmf-characterize` (characterization planning) and `bmf-implement` (differential test
execution in the migration dev loop), per DESIGN-BRIEF §3's testing levels: characterization →
integration (Testcontainers) → contract → differential → E2E. This file never runs tests itself —
it supplies recipes the calling skill executes and cites as evidence.

## 1. SQL Server Testcontainer specifics

Use `mcr.microsoft.com/mssql/server:2022-latest`, or the version matching legacy production when
known — pin it, don't assume latest matches production (a verification point if unconfirmed).
Never substitute EF InMemory or SQLite for behavior-critical DB work (DESIGN-BRIEF §3): InMemory
has no query translation, no constraints, no transactions, and silently accepts LINQ it cannot
actually execute against SQL Server; SQLite has no stored procedures, most collations, sequences,
or `MERGE`, and diverges on type affinity (no real `decimal(p,s)`, no `datetime2` precision).
Every row below either does not reproduce on those substitutes or reproduces *differently* —
worse than not reproducing, because it hides the divergence instead of failing loudly.

| Behavior | Why it matters | Recipe |
| --- | --- | --- |
| Stored procedures | Legacy ADO.NET/EF6 code calls sprocs directly (`detection.md` §5); modern's translation/rewrite must match row-for-row (business columns only) | Seed from a schema+sproc dump, invoke both call paths, diff result sets |
| Views | Views can embed business rules (filters, computed columns) invisible to application code | Query the view through both paths under the same seed; diff rows, not row count |
| Triggers | `AFTER`/`INSTEAD OF` triggers fire regardless of writer; a modern path bypassing a trigger-dependent side effect silently loses behavior | Write through each implementation; assert the trigger's side-effect table/column matches, not just the direct write |
| Constraints (`CHECK`/FK/unique) | Legacy may rely on the constraint to reject state application code never validates itself | Feed both an input that should violate the constraint; assert identical rejection (same error class, no partial commit) |
| `TransactionScope` | Ambient scope auto-escalates to MSDTC when it spans connections or crosses `async` without `TransactionScopeAsyncFlowOption.Enabled`; modern explicit-transaction code doesn't escalate the same way | Test a multi-statement legacy `TransactionScope` operation; confirm modern's commit/rollback matches on the same failure injection, and neither drops the transaction across an `await` (behavior has shifted across .NET versions — verify against the actual target) |
| Isolation levels | Legacy may rely on default `READ COMMITTED` or explicit `SERIALIZABLE`/snapshot isolation | Run concurrent read/write pairs under each implementation at the same isolation level; assert the same conflict/blocking outcome |
| Locking / deadlocks | Legacy may rely on implicit lock escalation or `WITH (NOLOCK)`/`UPDLOCK` hints with no direct EF Core equivalent | Reproduce known contention (two workers, same row) against both; compare deadlock/timeout behavior, not just the happy path |
| Decimal precision / rounding | `decimal` vs `decimal(p,s)`/`money` rounding differs, especially across EF6 → EF Core provider changes | Compare stored/returned values for precision-edge inputs (extra decimal places, banker's- vs away-from-zero-rounding boundaries) |
| Collations | String comparison/sort order (case, accent sensitivity) depends on DB/column collation, not .NET string comparison | Test equality/sort on strings differing only by case or diacritics against the actual configured collation |
| Identity / sequences | `SCOPE_IDENTITY()`/`@@IDENTITY` semantics; EF6 vs EF Core identity-retrieval-after-insert; `SEQUENCE` with `CACHE` can gap per session | Insert via both paths; assert identity/sequence value and ordering match relative to concurrent inserts — don't assert contiguity unless legacy actually requires it |
| `NULL` handling | Three-valued logic (`NULL = NULL` is not true) trips up C#-null-check-to-LINQ translations | Test predicates/joins against seeded `NULL`s; compare both implementations' filtered result sets |
| Date/time types | `DateTime` (legacy, often `datetime`, ~3ms rounding) vs `DateTime2`/`DateTimeOffset` (finer precision, timezone-aware) — a mapping change silently truncates/shifts values | Round-trip sub-millisecond and rounding-boundary values through both; diff stored vs retrieved, not just retrieved vs input |
| EF6-vs-EF-Core generated SQL | The two ORMs are not drop-in replacements for the same LINQ; translation differences change which rows return or how NULLs propagate | Capture generated SQL for equivalent LINQ (`ToQueryString()` on EF Core; profiler/logging on EF6); diff both SQL and result set |
| — `GroupBy` translation | EF6 often evaluates `GroupBy`+aggregates client-side (silent full-group memory load); EF Core translates most shapes server-side but has historically rejected/mistranslated some (varies by version — verify, don't assume parity) | Run the same query through both; compare result sets **and** confirm EF Core didn't throw a client-eval error for a shape EF6 silently accepted |
| — Cascade delete/update | EF6's default cascade convention doesn't always match EF Core's (EF Core defaults some optional-FK shapes to `ClientSetNull`/`Restrict`) | Delete a parent with dependent children through both under the same FK shape; assert identical outcome (cascade vs rejection vs orphan), not just "no exception" |

### 1.1 Deterministic seeding recipe

1. **Container** — fresh start, no reused volume between runs; wait on health check, not sleep.
2. **Schema** — versioned scripts or a DACPAC (`sqlpackage /Action:Publish`), never
   `EnsureCreated()`/migrations-as-source for a brownfield target with a real legacy schema.
3. **Reference data** — shared lookup/config tables (currency codes, status enums, tenants),
   applied once per container from a versioned seed script.
4. **Scenario seed** — the fixture's `database.sql` pre-state, layered on reference data.
5. **Run** — the code path under test (legacy, modern, or both for differential).
6. **Capture** — the business-level observation (§2), not raw table dumps.
7. **Reset** — restore from a post-step-3 snapshot/checkpoint (fastest), or Respawn-style
   truncate-and-reseed that resets identity seeds and re-applies reference data. Never rely on
   transaction-rollback-per-test alone when the code under test opens/commits its own
   transactions (legacy `TransactionScope` code does) — that breaks exactly what row 5 tests.

### 1.2 Connection handling for parallel test classes

- One container per test collection/fixture scope, not per test method — startup is the expensive
  part.
- Each parallel test class gets its own **database** on the shared container
  (`CREATE DATABASE Test_<class>_<runid>`), avoiding cross-class lock contention during
  isolation/locking tests.
- Cap `Max Pool Size` to what the container's resource limits sustain across all parallel classes
  combined — pool exhaustion masquerades as flakiness.
- Tests that intentionally provoke deadlocks/timeouts run in a **serialized** (non-parallel)
  collection; parallel execution can mask or spuriously trigger unrelated contention.

## 2. Differential harness with a legacy net48 side

Legacy and modern never share a process (framework/runtime conflicts) — the harness runs them as
two processes against one shared database:

- **Legacy side**: the orchestrator starts the legacy artifact as a separate OS process — the
  compiled `.exe` for a Windows Service/console host, or IIS Express (`iisexpress.exe
  /site:<name> /config:<applicationhost.config>`) for WebForms/ASMX/WCF — with its connection
  string **overridden** to the Testcontainer instance (env var, a test-only `web.config`
  transform, or an `app.config` override file on the command line). Never point legacy at a real
  environment's database.
- **Modern side**: runs **in-proc** in the test process (`WebApplicationFactory<T>`, or direct
  invocation of the application-layer entry point) against the same container.
- Drive both through the same harness: same `database.sql`, same `input.json`, submitted via HTTP
  (WebForms/WCF/ASMX/Web API — §3 covers WebForms specifics) or direct invocation for a service's
  business-logic entry point (bypassing the host shell so the diff compares logic, not hosting).
- Compare **business-level observations only** — response business fields, side-effect records —
  never raw DB rows (audit columns, GUIDs, timestamps legitimately differ, DESIGN-BRIEF §3).
- Persist `fixtures/<capability>/{input.json, database.sql, expected.json}` in git.
  `expected.json` is produced once from the **legacy** system (the behavioral oracle) — never
  generated from the modern side.

### 2.1 Sanitizing captured production fixtures

Before a production-captured fixture is committed, apply a deterministic, re-runnable
sanitization script (never a one-time manual edit — recapture must stay reproducible):

- Redact secrets **by location**, not by inspection (guardrails.md §2): connection strings, keys,
  tokens, certs become `REDACTED`; the script asserts it found something at each expected
  location — a silent no-op redaction is worse than an obvious one.
- Replace PII (names, emails, phone numbers, IDs, addresses) with synthetic values keyed by a
  stable hash of the original, so the same source value maps to the same synthetic value across
  the fixture set — preserving cross-table referential behavior without preserving identity.
- Treat non-business identifiers that legitimately vary per run (GUIDs, audit timestamps, identity
  values) as placeholders in `expected.json`'s comparator, rather than freezing them.
- Drop unrelated large payloads or tables pulled in by a broad capture query — a fixture holds the
  minimum state the scenario needs, not a convenience-sized database subset.
- Record what was sanitized (fields, row counts) as fixture provenance, so a reviewer can tell a
  sanitized production fixture from a hand-authored synthetic one.

## 3. WebForms characterization options (ranked)

Characterizing a WebForms page means characterizing its postback cycle, not just its initial
render. Prefer the cheapest option that still captures the behavior that matters:

| # | Option | When to use | How |
| --- | --- | --- | --- |
| 1 (preferred) | Extract-logic-then-unit-test | Business logic can leave the code-behind event handler without changing behavior | Write a characterization test against the code-behind method **as it exists today** (direct call, supplying the state it reads from `Page`/`ViewState`/`Session`); confirm it passes; extract; re-run the same test unchanged. Extraction is trusted only once both pass identically — fastest, least flaky, no HTTP/ViewState involved |
| 2 | HTTP-level against IIS Express | Logic can't be safely extracted from WebForms lifecycle/control-tree state | `GET` first to capture a **fresh** `__VIEWSTATE`/`__EVENTVALIDATION` (page/session-dependent — never hardcode and replay a captured token, it fails validation on a rebuilt page); `POST` form fields + those tokens + `__EVENTTARGET`/`__EVENTARGUMENT` for the control under test |
| 3 (last resort, few) | UI automation (real browser) | Behavior depends on client-side script (JS validation, dynamic DOM, `UpdatePanel` partial-render timing) HTTP replay can't exercise | Drive a real browser against the running legacy site; expensive and flaky by nature — prove option 2 can't reproduce the behavior before defaulting here, and keep the set as small as the actual gap requires |

A page with multiple distinct postback paths (different `__EVENTTARGET`s) needs one fixture set
per path — collapsing them loses branch-specific coverage.

What to record as the observation regardless of option (never raw HTML bytes — CSS, whitespace,
ViewState-token content are not behavior):

- **Response semantics**: status, `Response.Redirect`/`Server.Transfer` target, the specific
  business-relevant fields/fragments that changed — not a full-page diff.
- **DB observation**: business-column before/after state, plus any session-state mutation that
  outlives the single postback.
- **Outbound calls**: any external call triggered (endpoint + payload, secrets redacted per
  guardrails.md §2).

Store as `fixtures/<capability>/{input.json (form fields + postback target), database.sql
(pre-state), expected.json (business-relevant output + redirect target + session diff)}`.

## 4. Windows Service job characterization

A job's behavior is trigger + side effects, not `ServiceBase` plumbing:

- **Preferred**: invoke the job's logic seam directly — a testable `IJob.Execute()`/`RunOnce()`
  method separate from `OnStart`/`OnStop` and the Service Control Manager lifecycle. If no such
  seam exists, introducing one is a refactor: characterize behavior through the console-mode path
  below *first*, then extract, then re-run the same characterization against the seam before
  trusting it as equivalent (same discipline as §3 option 1).
- **Fallback**: run in **console mode** — most legacy services already gate `Main` on
  `Environment.UserInteractive` or a `-console` flag for local debugging; reuse that entry point.
  Combine with **time control**: inject a clock abstraction (`IClock`/`TimeProvider`, or make
  existing `DateTime.Now` call sites mockable) so timer triggers fire deterministically instead of
  waiting on wall-clock time. Never mutate the OS system clock, and never share a mutated-clock
  process with anything else in the same CI job.

**Golden-master workflow** — same fixture shape and git location as the differential harness
(§2); a job's characterization fixture *is* its differential/regression baseline:

```
fixtures/<capability>/
  input.json      # trigger condition: timer fire, message payload, poll result
  database.sql    # pre-state
  expected.json   # DB post-state diff, queue messages published (payload + destination),
                   # external calls made (endpoint + payload, secrets redacted),
                   # job completion/failure signal
```

For a job with duplicate-execution exposure (`detection.md` §4 "no idempotency guard"), the
characterization must include a **concurrent-trigger** fixture — fire the job twice concurrently
against the same seeded state, and record legacy's actual behavior (double-process, skip, error)
as the oracle. Required before the workload can be strangled onto a second runner
(guardrails.md §7).

## 5. Shadow-mode recipe for jobs

Before cutover, a critical job runs in **shadow mode**: modern observes real production
triggers/input but produces no real side effects, and its would-be outcome is compared against
legacy's actual outcome (DESIGN-BRIEF §3). This needs a **side-effect suppression seam** on the
modern side for every outward effect the job has:

- Identify every side-effect boundary — DB writes, queue/message publishes, outbound HTTP/SOAP
  calls, file writes, emails. Each becomes an injectable sink behind an interface modern already
  depends on, or a newly introduced one (introducing the seam is itself a behavior-preserving
  refactor that needs its own characterization test before the shadow run trusts it).
- In shadow mode, swap each sink for a staging/no-op implementation that records what it *would*
  have done (payload, destination, timestamp) instead of executing it. The job's control flow and
  decision logic run for real — only the outward effect is suppressed.
- Run legacy live (real side effects, real outcome) and modern shadow (suppressed side effects,
  recorded would-be outcome) against the **same trigger**; compare using the same comparator as
  the differential harness (§2).
- Log discrepancies without blocking legacy — shadow mode is observation-only; a discrepancy is a
  finding for `bmf-validate`, never a reason to alter legacy's outcome or retry.
- Promotion out of shadow mode (enabling modern's real side effects, disabling legacy's) is a
  `bmf-validate`/milestone decision against wave-level criteria (e.g. N consecutive matching runs,
  a minimum observation window) — this pack supplies the comparison recipe, not the threshold.
