# .NET Technology Pack — Testing Recipes

Supports `bmf-characterize` (characterization planning) and `bmf-implement` (differential test
execution in the migration dev loop), per DESIGN-BRIEF §3's testing levels: characterization →
integration (Testcontainers) → contract → differential → E2E. This file never runs tests itself —
it supplies recipes the calling skill executes and cites as evidence.

## 1. SQL Server Testcontainer specifics

Use the `mcr.microsoft.com/mssql/server:2022-latest` image (or the version matching the legacy
system's production SQL Server, when known — pin it, don't assume latest matches production
behavior). Never substitute EF InMemory or SQLite for behavior-critical DB work (DESIGN-BRIEF
§3) — engine-specific behaviors below do not reproduce there.

Engine behaviors worth testing explicitly, because legacy and modern code paths can silently
diverge on them:

| Behavior | Why it matters | Recipe |
| --- | --- | --- |
| Stored procedures | Legacy ADO.NET/EF6 code frequently calls sprocs directly (`detection.md` §5); EF Core's translation and any rewritten sproc-calling code must match output row-for-row (business columns only) | Seed the Testcontainer from a schema+sproc dump (`database.sql` fixture), invoke both legacy and modern call paths, diff the returned result sets |
| Transactions | Ambient `TransactionScope` (legacy) vs `DbContext.Database.BeginTransaction`/explicit scopes (modern) can differ in escalation to distributed transactions (MSDTC) | Test a multi-statement operation that legacy wraps in `TransactionScope`; confirm modern equivalent commits/rolls back identically on the same failure injection |
| Isolation levels | Legacy code may rely on default `READ COMMITTED` or explicit `SERIALIZABLE`/snapshot isolation; a silent isolation-level change alters concurrency behavior | Run concurrent read/write pairs under each implementation at the same configured isolation level; assert the same conflict/blocking outcome |
| Decimal precision | .NET `decimal` vs SQL `decimal(p,s)`/`money` rounding differences, especially across EF6 → EF Core provider changes | Compare stored and returned values for known precision-edge inputs (e.g. currency values with more decimal places than the column scale) |
| Collations | String comparison/sort order (case sensitivity, accent sensitivity) depends on database/column collation, not just .NET string comparison | Test equality/sort operations on strings that differ only by case or diacritics against the actual configured collation |
| Identity columns | `SCOPE_IDENTITY()`/`@@IDENTITY` semantics, and EF6 vs EF Core's handling of identity retrieval after insert (including inserts inside a transaction or trigger) | Insert via both paths, assert the retrieved identity value and its ordering relative to concurrent inserts match |
| `NULL` handling | Three-valued logic (`NULL = NULL` is not true) trips up code translated from imperative C# null checks into LINQ/SQL | Test predicates and joins against seeded `NULL` values in nullable columns; compare both implementations' filtered result sets |
| Locking / deadlocks | Legacy code may rely on implicit lock escalation or explicit `WITH (NOLOCK)`/`UPDLOCK` hints that have no direct EF Core equivalent | Reproduce a known contention scenario (two workers updating the same row) against both implementations; compare deadlock/timeout behavior, not just the happy path |
| EF6-vs-EF-Core generated SQL | Query translation differences (e.g. `Contains`, `GroupBy`, client-vs-server evaluation) can change which rows come back or how NULLs propagate | Capture the generated SQL for equivalent LINQ queries under EF6 and EF Core (`ToQueryString()` on EF Core; SQL profiler/logging on EF6); diff both the SQL and the result set |

## 2. .NET Framework legacy-process orchestration for differential runs

Differential testing (DESIGN-BRIEF §3) needs the **legacy** implementation runnable alongside the
modern one, even though the modern host may target a different OS/runtime than the legacy
`net48`/IIS process requires:

- Run the legacy process in its native requirement (Windows container, Windows CI runner, or IIS
  Express for WebForms) as a separate process/container from the modern one — never attempt to
  load legacy and modern assemblies into the same process (framework/runtime conflicts).
- Drive both through the same external harness: same seeded database state
  (`fixtures/<capability>/database.sql`), same input (`input.json`), captured via HTTP call (for
  WebForms/WCF/ASMX/Web API) or direct invocation (for a service's business-logic entry point,
  bypassing the host shell so the differential compares logic, not hosting mechanics).
- Compare **business-level observations only** — response body business fields, side-effect
  records (rows written, messages published), not raw DB rows (audit columns, GUIDs, timestamps
  legitimately differ per DESIGN-BRIEF §3).
- Persist the golden-master fixture triple in git: `fixtures/<capability>/{input.json,
  database.sql, expected.json}`. `expected.json` is produced once from the **legacy** system (the
  behavioral oracle, DESIGN-BRIEF §2.3) and is the target the modern implementation must match —
  never generated from the modern side.
- For capabilities classified critical, add a **shadow mode** run before cutover: modern observes
  production input, produces no side effects, results are compared against legacy's actual
  production outcome (DESIGN-BRIEF §3) — this reuses the same comparison harness, with modern's
  writes routed to a no-op/staging sink.

## 3. Characterization recipes

**WebForms postbacks.** A page's behavior is defined by its postback cycle, not just its initial
render:

- Capture the full postback input: form field values, `__VIEWSTATE`, `__EVENTTARGET`/
  `__EVENTARGUMENT` for the control that triggered the postback (from `detection.md` §1's
  ViewState/UpdatePanel signals).
- Capture the observable output: which business-relevant HTML fragments changed (not
  byte-for-byte markup — CSS/whitespace/ViewState-token differences are not behavior),
  `Response.Redirect`/`Server.Transfer` targets, and any session-state mutation.
- Store as `fixtures/<capability>/{input.json (form fields + postback target), database.sql
  (pre-state), expected.json (business-relevant output + redirect target + session diff)}`.
- A page with multiple distinct postback paths (different `__EVENTTARGET`s) needs one fixture set
  per path — collapsing them loses coverage of branch-specific behavior.

**Service jobs (Windows Services).** A job's behavior is defined by trigger + side effects:

- Capture the trigger condition (timer fire, message received, poll interval elapsed — from the
  workload classification in `workload-mechanisms.md`) as the fixture's `input.json`.
- Capture every side effect: DB writes (`database.sql` pre-state + expected post-state diff),
  queue messages published (payload + destination), external calls made (endpoint + payload,
  secrets redacted per guardrails.md §2), and the job's own completion/failure signal.
- For a job with duplicate-execution exposure (`detection.md` §4 "no idempotency guard"), the
  characterization must include a **concurrent-trigger** fixture — fire the job twice
  concurrently against the same seeded state, and record legacy's actual behavior (does it
  double-process, does it skip, does it error) as the oracle. This is required before the
  workload can be strangled onto a second runner (guardrails.md §7).
