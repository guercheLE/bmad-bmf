# .NET Technology Pack — Data Access Migration

Deepens `migration-map.md`'s EF6→EF Core row and `testing-recipes.md`'s SQL Server Testcontainer
recipes with the behavioral detail needed to write real differential tests, not just port code.
Consumed by `bmf-characterize` (what to characterize before touching a `DbContext`),
`bmf-implement` (differential test authoring during the migration dev loop), and `bmf-architect`
(transaction-strategy Decision Register entries). Stateless and read-only per SKILL.md's
Guardrails — this file supplies tables the calling skill turns into `EVID-*`/`ART-*` entries; it
never mints them itself.

## 1. EF6 → EF Core behavioral difference catalog

EF Core's major version tracks the .NET major version from EF Core 6 onward (`net6.0`→EF Core 6,
… `net10.0`→EF Core 10). Rows marked **†** changed behavior across EF Core versions — resolve the
capability's actual target EF Core version and confirm against that version's release notes before
asserting the specific mechanism; treat the row as a **verification point (spike)**, not a fact,
until confirmed. Every row still produces a differential test regardless of version specifics.

| Difference | Risk if unaddressed | Test to write | Detect via |
| --- | --- | --- | --- |
| Lazy-loading default & proxies — EF6 auto-proxies `virtual` navigation properties and lazy-loads by default; EF Core is opt-in only (`Microsoft.EntityFrameworkCore.Proxies` + `UseLazyLoadingProxies()`, or an injected `ILazyLoader`) | Code that reads a navigation property outside the original query (after mapping to a DTO, in a view, post-`SaveChanges`) silently gets `null`/empty instead of a lazy fetch — wrong output, no exception | Differential test that reads the navigation property at the same point in the call sequence the legacy code does (not just inside the original LINQ query); assert non-null/populated on both sides | `grep -rn "\.Include(" --include=*.cs "$REPO"` at read sites *lacking* an Include for a navigation the entity exposes as `virtual` — source-reference, medium (absence-based, needs review corroboration) |
| Cascade delete semantics — EF6 convention cascades required/identifying relationships and many-to-many join tables; EF Core's default `DeleteBehavior` (Cascade for required FK, ClientSetNull for optional) is similar but diverges on composite keys, TPH inheritance, and auto-generated many-to-many join entities **†** | Orphaned rows where EF6 cascaded, or unexpected cascades where it didn't — silent data-shape divergence, not an exception | For every FK relationship, delete the principal against seeded state and assert the dependent rows' fate (deleted/nulled/blocked) matches legacy | Enumerate FKs via `INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS` against the Testcontainer schema — sql-reference, high |
| Client-vs-server evaluation — EF6 silently evaluates unsupported LINQ operators client-side (pulls more rows, applies the operator in memory); EF Core 3.0+ throws for most client evaluation outside the final projection **†** | Queries that "worked" under EF6 (slowly) fail outright under EF Core — a functional break, not just a performance one | For every query using a non-translatable method (custom methods, complex string ops), a unit test against the real provider (never EF InMemory) asserting it translates or was rewritten | Not grep-detectable — LINQ translatability requires per-query review; enumerate via Roslyn or manual pass as a **Spike**, not a deterministic signature |
| GroupBy / aggregate translation — EF6 often evaluates `GroupBy` client-side; EF Core's SQL `GROUP BY` translation for aggregates-after-GroupBy improved materially from EF Core 5 onward **†** | Correct totals on both sides can still diverge in row-set granularity (which representative row comes back per group) | Differential test comparing exact aggregate values *and* row count per group key, not spot-checked totals | `grep -rn "\.GroupBy(" --include=*.cs "$REPO"` — source-reference, high (flags review need, not outcome) |
| Include/ThenInclude & split queries — EF6 has no split-query option; multiple collection `.Include()`s always produce one joined query with row duplication (cartesian growth). EF Core added opt-in `AsSplitQuery()` (5.0+); the shared default in both remains one query | Naively porting the `.Include()` chain is usually correctness-safe (same join semantics) but can regress latency badly on wide fan-out — a shadow-mode risk, not just a unit-test one | Row-count/content differential test plus a latency budget check under production-shaped data volume for entities with 2+ collection Includes | `grep -rn "\.Include(.*\.Include(\|ThenInclude" --include=*.cs "$REPO"` — source-reference, high |
| Tracking behavior & identity conflicts — both default to tracking ON for `DbSet` queries; EF Core's change tracker is stricter about entity-identity conflicts (throws on tracking two instances with the same key in scenarios EF6 tolerated) **†** | Code that queries the same entity twice into one context (common in undisciplined EF6 code) throws under EF Core instead of returning a stale/duplicate tracked instance | Replay characterized call sequences that touch the same entity ID more than once within one unit-of-work; assert no unexpected exception | `grep -rln "AsNoTracking()" --include=*.cs "$REPO"` signals awareness where present; its *absence* on high-traffic contexts is the real risk signal and needs a Spike, not a grep |
| Validation-on-save removal — EF6 runs DataAnnotations validation automatically before `SaveChanges`, throwing `DbEntityValidationException` on failure; EF Core performs **no automatic validation on SaveChanges**, stable across all EF Core versions to date | Invalid data EF6 rejected at the ORM layer now reaches the database (rejected there only if a schema constraint happens to catch it) — a silent validation gap | For every entity with DataAnnotations, save an intentionally invalid instance and assert the modern path still rejects it (via a `SaveChangesInterceptor`, FluentValidation, or explicit pre-save check added during migration) — never assume parity | `grep -rlE "\[Required\]|\[MaxLength|\[StringLength|\[Range\(" --include=*.cs "$REPO"` on entity classes — source-reference, high |
| EDMX / Database First designer gone — EF6's `.edmx` (conceptual/storage/mapping XML, visually designed) has no EF Core equivalent; EF Core Database First is one-time `dotnet ef dbcontext scaffold` code generation, and EDMX-only features (defining queries, designer-configured function imports) don't carry over | Any `.edmx` defining query or designer-only mapping not obviously visible in generated code is lost silently by a naive "regenerate the context" port | Inventory every `.edmx` defining query and complex mapping before scaffolding; differential-test each one explicitly — scaffolding can't flag what it can't represent | `detection.md` §8 "EDMX model file" signature — build-reference, high |
| Interceptors & SQL logging — EF6 uses `IDbCommandInterceptor`/`IDbConnectionInterceptor` via `DbConfiguration`, plus `Database.Log`; EF Core uses its own `IInterceptor` family (`ISaveChangesInterceptor`, `IDbCommandInterceptor`, …) via `AddInterceptors()`, plus `.LogTo()` — exact API surface landed across EF Core 3.0–5.0 **†** | Cross-cutting behavior on EF6 interceptors (audit columns, soft-delete filters, logging feeding observability) silently stops firing if not reimplemented — these are DESIGN-BRIEF §2.2 foundation concerns, not late discoveries | For every registered EF6 interceptor, assert the EF Core equivalent fires on the same trigger with the same side effect | `grep -rln "IDbCommandInterceptor\|IDbConnectionInterceptor\|DbConfiguration" --include=*.cs "$REPO"` — source-reference, high |
| Migrations history — EF6 Code First Migrations use `Up`/`Down` classes and a `dbo.__MigrationHistory` table; EF Core migrations use its own `Migration` classes and `__EFMigrationsHistory` table — different format, not compatible; switching mid-stream needs EF Core's history table seeded with a no-op "baseline" migration against the already-applied legacy schema, never a fresh `database update` run | A naive `dotnet ef database update` against a database that already has the legacy-produced schema tries to recreate existing tables/constraints — fails loudly, but late, if not caught before cutover | A schema-diff test asserting the baseline migration's generated DDL is empty against the real current (legacy-produced) schema | `find "$REPO" -iname "Configuration.cs" -path "*Migrations*"` (EF6 migrations config) — build-reference, high |
| Connection resiliency / retry — EF6 has no built-in transient-fault retry (hand-rolled `Polly` or Azure-specific `SqlAzureExecutionStrategy` only); EF Core ships `EnableRetryOnFailure()` on most providers, wrapping operations in a retry-safe execution strategy that **cannot** combine with a directly opened `Database.BeginTransaction()` without strategy-aware handling | Enabling `EnableRetryOnFailure()` on a `DbContext` that also opens explicit transactions throws `InvalidOperationException` at runtime — a common partial-port pitfall, not silent but easy to trigger | Exercise every explicit-transaction call site against a modern `DbContext` with retry enabled; assert no `InvalidOperationException`, or confirm retry is scoped per-operation instead of context-wide | `grep -rn "EnableRetryOnFailure" --include=*.cs "$REPO"` co-occurring with `grep -rn "Database.BeginTransaction" --include=*.cs "$REPO"` in the same DbContext — source-reference, medium (co-occurrence flags risk, doesn't confirm it fires) |

## 2. ADO.NET: `System.Data.SqlClient` → `Microsoft.Data.SqlClient`

| Change | Detail | Risk | Detect via |
| --- | --- | --- | --- |
| Package/namespace | `System.Data.SqlClient` is in maintenance mode (no new SQL Server features since ~2019); `Microsoft.Data.SqlClient` is the actively developed replacement — same type names (`SqlConnection`, `SqlCommand`, `SqlDataReader`), different namespace/package, mostly source-compatible via a `using` + package-reference swap, not 100% API-identical | Low-risk mechanical swap for common members; less-common APIs may differ — treat as **incremental**, per-project | `detection.md` §8 "SQL Server driver package" signature — build-reference, high |
| Encryption defaults **†** | `Microsoft.Data.SqlClient` changed the default `Encrypt` connection-string keyword toward mandatory encryption, and `TrustServerCertificate` defaults to `false` — a break from `System.Data.SqlClient`'s historical `Encrypt=false` default. Exact version boundary is a verification point; the practical failure mode (certificate-chain-trust errors against internal SQL Server instances with self-signed certs) is confident and common in brownfield estates | Connections that worked under the old default fail loudly at startup — not silent, but a Wave-0 foundation blocker if undiscovered until cutover | `grep -rniE "Encrypt=|TrustServerCertificate=" --include="*.config" --include="*.json" "$REPO"` — config-reference, high; absence of either keyword in a connection string is itself the risk signal, distinct from the driver-package signature above |
| Provider factory | `DbProviderFactories.GetFactory(string)` relied on machine.config-registered providers on .NET Framework; modern .NET has no machine-wide provider registry — generic/provider-agnostic ADO.NET code must call `DbProviderFactories.RegisterFactory("Microsoft.Data.SqlClient", SqlClientFactory.Instance)` explicitly at startup (exact minimum .NET version for this requirement is a verification point) | Code paths that resolve the provider by string name (rare, but present in some hand-rolled data-access abstractions) fail at runtime with no compile-time signal | `grep -rn "DbProviderFactories" --include=*.cs "$REPO"` — source-reference, high |
| DataSet / DataTable status | Still supported and functional on modern .NET — XML serialization, in-memory tabular manipulation, `DataAdapter` fill/update all work; not deprecated at the runtime level. Two real breaks: (1) `BinaryFormatter`-based serialization of a DataSet/DataTable is obsolete/disabled by default since .NET 5 and fully removed by .NET 9 — code caching or remoting a DataSet via `BinaryFormatter` must redesign to JSON/XML; (2) the VS "TableAdapter" wizard designer is classic-tooling-only (dev-time concern, not a runtime one) | Silent build/runtime failure only at the `BinaryFormatter` call site; everything else keeps working, which can mask that this needs checking at all | `grep -rln "BinaryFormatter" --include=*.cs "$REPO"` **and** `grep -rl "\.xsd" "$REPO"` for typed-DataSet designer files — source/build-reference, high |

## 3. Transactions: `TransactionScope`, MSDTC, and redesign options

`migration-map.md`'s mapping table row and its `TransactionScope`/MSDTC spike checklist own the
*mechanism* explanation (single-connection scope never needs MSDTC; multi-resource scope
escalates to a distributed transaction whose modern-.NET support is Windows-only, opt-in, and
version-dependent — confirm via that checklist before trusting any of it for a given capability).
Detection reuses `detection.md` §8's "TransactionScope / MSDTC escalation risk" signature, which
already corroborates the escalation heuristic (two-or-more distinct connections in the same
block) rather than asserting from the bare keyword alone.

This section supplies what that checklist doesn't: the **redesign options** once a capability's
spike confirms real multi-resource escalation risk. This is **Decision Register material**
(`decision.schema.json`), flagged here for `bmf-architect` to raise as `DEC-*` with
`status: ARCHITECTURAL_DECISION_REQUIRED`; this pack does not decide:

| Option | Pros | Cons | Constraints |
| --- | --- | --- | --- |
| Single-connection scope (redesign call sites to consolidate writes behind one connection) | No MSDTC dependency; works everywhere, including Linux containers | Requires code redesign; not always possible if two genuinely separate databases are involved | Only viable when the operation's resources can be consolidated behind one connection |
| Keep MSDTC (stay Windows-hosted, opt in to `ImplicitDistributedTransactions`) | Least code change; preserves exact legacy transactional semantics | Locks hosting to Windows, blocks containerization/Linux goals; MSDTC is operationally fragile | Requires MSDTC installed and firewall-configured; a recurring source of production incidents historically |
| Outbox pattern (business change + outbox row in one local transaction; a relay process publishes) | Avoids distributed transactions entirely; well-established for DB+messaging consistency | Introduces eventual consistency; relay/poller must itself be idempotent | New outbox table + relay worker — a Wave 0 Enabler candidate, not a business-capability task |
| Saga / process manager (sequence of local transactions with compensating actions) | Scales to N resources; handles partial failure explicitly | Highest redesign cost; compensation logic is business-semantics work, not mechanical | Only worth it for genuinely multi-service workflows — over-engineering for a two-table update |

## 4. Stored-procedure-heavy systems (`bmf_database_strategy=preserve`)

Under the default `preserve` strategy, the database schema and stored procedures remain the
source of truth — they are not migrated into ORM-managed schema/migrations. `detection.md` §8
already supplies the base signature (`CommandType.StoredProcedure`, `EXEC`/`EXECUTE`); this
section covers target-side mapping options once sprocs are confirmed to stay:

| Mapping option | Best when | Caveat |
| --- | --- | --- |
| Raw ADO.NET (`Microsoft.Data.SqlClient`) `SqlCommand` with `CommandType.StoredProcedure` | Code already calls sprocs via raw ADO.NET — lowest-risk carryover, namespace/package swap only (§2) | No tracking, no tooling benefit — fine when the call site already stands alone outside any `DbContext` |
| Dapper `.Query<T>`/`.Execute()` with `commandType: CommandType.StoredProcedure` | Project already references Dapper, or the team wants lighter mapping than a full ORM without adopting change tracking | Returned objects are plain POCOs — the caller is responsible for persisting any further mutation, there is no implicit `SaveChanges` |
| EF Core `FromSqlRaw`/`FromSqlInterpolated` into entity or keyless (`.HasNoKey()`) types | The rest of the `DbContext` already uses EF Core; keyless entities handle result shapes that don't match a tracked entity's key | Further LINQ composition after `FromSqlRaw` is limited — verify against the target EF Core version which shapes remain composable (spike) |
| EF Core SaveChanges-mapped sprocs (`.InsertUsingStoredProcedure()`/`.UpdateUsingStoredProcedure()`/`.DeleteUsingStoredProcedure()`) | Team wants full EF Core change-tracking ergonomics while sprocs remain the write path — **confirm this model-builder API against the target EF Core version (introduced EF Core 7) as a verification point** | The sproc's parameter list must match EF Core's expected input/output convention exactly, including a rows-affected output for concurrency-conflict detection — a schema-level constraint, not just a code-side mapping choice |

Choosing among these is a mechanical mapping decision, not a Decision Register item by default —
escalate to `DEC-*` only when a sproc's output shape is ambiguous enough that mapping it requires
a business-semantics call (e.g., one sproc returning heterogeneous result sets consumed
differently by different callers).

## 5. Dual-write, read-switch, and reconciliation

Cutover patterns for switching a capability's read/write path from legacy to modern data access
(dual-write windows, read-switch sequencing, reconciliation jobs) are strategy-and-sequencing
concerns, not data-access-behavior ones — the pattern itself lives in
`{bmf-skills-root}/bmf-implement/references/patterns/data-migration.md` and is not duplicated
here. Consult that file once this file's differential tests pass and the capability is ready to
plan its SWITCH stage (DESIGN-BRIEF §6 per-capability lifecycle).

That pattern's own §5 in turn consults this pack for the ADO.NET/EF-specific dual-write hook
points and SQL Server-specific reconciliation mechanics — supplied here, not there:

| Concern | .NET/SQL Server mechanic | Note |
| --- | --- | --- |
| Secondary-write hook (EF6) | Override `DbContext.SaveChanges()`/`SaveChangesAsync()` to issue the secondary write after the primary succeeds | Never inside the same `DbTransaction` as the primary write — a dual-write pattern's whole point is that the secondary can fail independently (§1 of `data-migration.md`) |
| Secondary-write hook (EF Core) | `ISaveChangesInterceptor.SavedChanges`/`SavedChangesAsync` (post-commit, not the pre-commit `SavingChanges`) — API landed with EF Core 3.0, **verify against target EF Core version as a spike** | Same independent-failure requirement as above |
| Change feed for reconciliation | SQL Server Change Data Capture (`sys.sp_cdc_enable_table`, `cdc.<capture_instance>_CT` — `detection.md` §9) or Change Tracking (lighter-weight, no history table) on the legacy database, if the legacy schema doesn't already expose one | Deterministic and server-side — avoids polling business tables directly for the reconciliation job's input |
| Reconciliation comparison query | A query joining old-store and new-store on the capability's natural/business key, selecting only business columns (never generated identity, audit timestamp, or row-version columns — DESIGN-BRIEF §3) | Feeds `data-migration.md` §3's classification step; this pack supplies the query shape, not the divergence-classification policy |
