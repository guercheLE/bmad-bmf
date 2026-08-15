# Real-Infrastructure Test Plan — Testcontainers

Step 2 of `bmf-characterize`. Read-only (`guardrails.md` §1) — this step **plans** the
infrastructure test strategy; it does not start a container. Input: `CHAR-TARGET-*` register from
`strategy.md`. Output: infra plan under `artifacts/characterization/`.

## Why Testcontainers, never in-memory substitutes

`DESIGN-BRIEF.md` §3 is explicit: real infrastructure via Testcontainers, **never EF
InMemory/SQLite substitutes for behavior-critical DB work**. In-memory substitutes silently pass
tests that would fail (or subtly diverge) against the real engine, because they don't implement
the engine's actual semantics. The point of this step is to name, per infra dependency found in
recon evidence, exactly which real-engine behaviors are load-bearing enough that a substitute
would hide a regression.

## SQL Server (first-class; most legacy .NET Framework estates)

Engine behaviors worth testing that EF InMemory/SQLite cannot faithfully reproduce — check each
against the `CHAR-TARGET-*` register and include only what a selected target actually exercises:

- **Identity/sequence behavior**: `IDENTITY` seed/increment, `@@IDENTITY` vs `SCOPE_IDENTITY()`
  divergence under triggers.
- **Decimal/float precision**: `decimal(p,s)` truncation/rounding on assignment, `float` rounding
  error propagation through calculations.
- **String semantics**: collation-driven comparison/sort/case-(in)sensitivity, `varchar(n)`
  silent truncation, `NULL` propagation in comparisons and aggregates (SQL three-valued logic).
- **Constraints and triggers**: FK cascade behavior, check-constraint enforcement, `AFTER`/
  `INSTEAD OF` triggers, computed/default columns.
- **Concurrency control**: `rowversion`/`timestamp` optimistic concurrency, isolation-level
  behavior (`READ COMMITTED` default vs `READ COMMITTED SNAPSHOT`), lock/deadlock behavior under
  concurrent writers.
- **Date/time types**: `datetime` (rounded to ~3ms) vs `datetime2` precision, timezone-naive
  storage semantics.
- **Set-based nondeterminism**: `TOP` without `ORDER BY`, `MERGE` statement semantics, bulk
  operations (`SqlBulkCopy`).
- **Error surfaces**: exact exception/error-code shape raised by constraint violations — a
  substitute that raises a different exception type breaks retry/error-path characterization
  (`strategy.md` category "Error/retry paths").

## Other infrastructure (only what recon evidence shows is actually used)

| Dependency | Testcontainer | Behaviors worth testing |
| --- | --- | --- |
| RabbitMQ | `rabbitmq` image | Message ordering, nack/requeue, DLQ routing, exchange/routing-key matching, consumer prefetch |
| Redis | `redis` image | TTL/expiry, atomic ops (`INCR`, `SETNX`), pub/sub delivery, eviction under a configured policy |
| Azure Storage | Azurite | Blob leasing, queue visibility timeout, table entity concurrency (ETags) |
| External HTTP/SOAP APIs | WireMock | Stubbed contract responses **and** fault injection (timeout, 5xx, malformed body) to characterize retry/error paths |
| Outbound email | SMTP test double (e.g. smtp4dev) | Capture without real delivery; assert business content (template + key fields), never assert raw MIME |

Only plan a container for infrastructure a *selected* `CHAR-TARGET-*` actually touches — this is
still value-over-coverage (`strategy.md` §1), not "containerize everything found in recon."

### Delegation

If the infra inventory isn't already fully resolved in recon evidence, delegate a scoped
`infrastructure-analyst` pass, `PARALLEL_SAFE` with the `strategy.md` category delegates:

```yaml
context:
  purpose: "Confirm infra dependency versions/editions for Testcontainers image pinning"
  required: [ART-RECON-<connection-strings-inventory>, ART-RECON-<integration-inventory>]
  optional: []
  excluded: [<raw repository access>]
```

Connection strings and other credentials referenced by recon evidence are never resolved to
values here — only engine/version/edition facts needed to pin an image. Any credential found is
reported `SECRET FOUND … Value: REDACTED` (`guardrails.md` §2), never included in the plan.

## Seeded-scenario determinism recipe

Every fixture scenario (`strategy.md` §3) runs through the same repeatable pipeline so a
comparison is never contaminated by container drift or ordering:

1. **Container** — start from a pinned image tag (never `:latest`); match the production
   engine's version/edition where recon evidence identifies it (`INFERENCE` if not exact).
2. **Schema** — apply schema from the legacy DB's extracted DDL (deterministic tool output per
   `epistemics.md` §6, never LLM-reconstructed schema).
3. **Reference data** — load minimal, versioned lookup/config data every scenario needs (not
   scenario-specific).
4. **Scenario seed** — apply the fixture's `database.sql` (scenario-specific preconditions only).
5. **Run** — execute the operation against the seeded container using the fixture's `input.json`.
6. **Capture** — record the business-level observation (`strategy.md` §4) into `expected.json`.
7. **Reset** — tear down or roll back to a clean state before the next scenario; never reuse
   container state mutated by a prior scenario, and never run two scenarios concurrently against
   one mutable container instance.

Determinism controls: freeze the clock (inject a fixed time provider) wherever the target reads
current time; use a deterministic seed for any randomness the legacy code exercises, or exclude
the resulting field from comparison per `strategy.md` §4; pin the container's collation/locale/
timezone to match production; never assert on fields whose value is inherently
run-dependent (identity values, GUIDs, timestamps) unless the business logic itself depends on
their ordering, in which case assert relative order, not literal value.

## Legacy-process orchestration caveat

The differential harness (`differential.md`) needs the *legacy* .NET Framework code path to run
against the *same* seeded container as the modern code path — but .NET Framework does not run
in-process alongside a modern .NET test host. Plan for a **separate legacy process** sharing the
container:

- The legacy path runs out-of-process (its own console harness, the actual IIS/WCF endpoint, or
  a thin invocation shim over the existing business logic — whichever recon evidence shows is
  the real entry point), pointed at the same container's connection string/port as the modern
  process under test.
- Sequence, don't parallelize, legacy and modern runs against one seeded scenario instance
  (step 4 above is scenario-specific and mutable) to avoid nondeterministic cross-talk between
  the two processes; re-seed between the legacy run and the modern run using the identical
  `database.sql`.
- **Windows dependency**: .NET Framework's IIS/WCF hosting typically requires a Windows runtime,
  unlike the modern cross-platform .NET path — flag this as an infra constraint (Unknown/
  Assumption: "CI provides a Windows agent capable of hosting the legacy process"; escalate to a
  Spike if unconfirmed) rather than assuming it away.
- Record this orchestration shape once per legacy runtime, not per scenario, in
  `artifacts/characterization/infra-plan.md`; `differential.md` references it rather than
  re-deriving it.

## Output

`artifacts/characterization/infra-plan.md` (containers needed, pinned images, engine-behavior
checklist per §SQL Server/Other, legacy-process orchestration note) plus any
`unknowns/UNKNOWN-*.md` for unconfirmed infra facts (e.g. exact SQL Server edition, Windows CI
availability). Hand the infra plan to `differential.md`.
