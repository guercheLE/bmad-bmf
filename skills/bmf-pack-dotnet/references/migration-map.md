# .NET Technology Pack — Migration Map

The canonical legacy → modern mapping table for `.NET Framework → modern .NET`. Consumed by
`bmf-strategy` (choosing strangler mode per capability, DESIGN-BRIEF §2.1) and `bmf-architect`
(target/transitional architecture, ADRs, Decision Register entries). Every row cites the
`detection.md` signature(s) that trigger it — a mapping is only proposed when evidence exists
(guardrails.md §4); it is never applied speculatively.

Strategy vocabulary used below: **multi-target** (build the same code for `net48` + the modern
TFM simultaneously, a bridge, not an end state), **incremental** (migrate piece by piece behind a
stable contract, both implementations coexist for a period), **strangler** (DESIGN-BRIEF §2.1 —
routing for web, job-ownership for services), **replace-host** (keep the business logic, swap
only the hosting shell), **adapter-first** (introduce an abstraction now, swap the implementation
behind it later, zero behavior change at introduction time), **replace** (no incremental path;
old and new coexist only until cutover, then old is deleted outright), **redesign (DECISION)**
(business-semantics change — never mechanical; requires a Decision Register entry per
guardrails.md §3 before any backlog item may depend on the outcome), **spike (verification
point)** (a .NET behavioral fact that varies by version/platform and must be confirmed against the
actual target framework version before the mapping is trusted — becomes a Spike backlog item per
DESIGN-BRIEF §6, never asserted as settled fact).

## Mapping table

| Legacy | Modern target | Strategy | Risk factors | Evidence source | Decision Register? |
| --- | --- | --- | --- | --- | --- |
| Domain / business logic (POCOs, services, no framework coupling) | Same code, retargeted | **multi-target** (`net48` + `bmf_target_framework`) | Low if already framework-agnostic; API surface differences (`System.Web`, `System.Configuration`) if coupled | `detection.md` §1–§9 (absence of framework coupling markers) | No |
| EF6 `DbContext` (Code First or Code First from Database) | EF Core `DbContext` | **incremental**, per-DbContext | LINQ translation differences, migrations history divergence, tracking/behavior differences (see `testing-recipes.md` "EF6-vs-EF-Core SQL") | `detection.md` §5 | No (mechanical, but each DbContext needs a differential-test gate before cutover) |
| EDMX (`.edmx` designer model, DB First / Model First) | EF Core `DbContext` (scaffolded from DB or hand-authored Code First) | **spike → rewrite** — EF Core ships no visual designer and no EDMX reader; there is no incremental or automated conversion path | Designer-only features (complex-type mapping, stored-proc function imports, TPT/TPH inheritance drawn in the designer) must be re-expressed in code; scope of rework depends on how much the EDMX customizes beyond a plain table mapping | `detection.md` §5 (extend: `find "$REPO" -iname "*.edmx"`) | No (mechanical target is unavoidable), but the **rewrite-vs-scaffold** approach is a spike outcome, not an assumption |
| WebForms (.aspx/.ascx/.master) | ASP.NET Core (Razor Pages/MVC, or a chosen SPA behind it) | **strangler** (routing mode, DESIGN-BRIEF §2.1) | Postback/ViewState semantics have no modern equivalent — must be characterized before port, not assumed; session-state coupling; UpdatePanel partial-postback flows | `detection.md` §1 | Frontend framework choice is `HUMAN_DECISION_REQUIRED` (guardrails.md §3) — the *strangler mechanism* (routing) is not a decision, the *rendering technology* is |
| `ServiceBase` Windows Service | Worker Service (`BackgroundService`) | **replace-host** — business logic in the `OnStart`/loop body moves into the new host's `ExecuteAsync`, host shell only is replaced (`.UseWindowsService()` if the interim host must still run as a Windows Service) | Duplicate-execution exposure during the coexistence window (guardrails.md §7 — idempotency/locking is a *prerequisite*, not a nice-to-have) | `detection.md` §4 | Only if the workload classification (`workload-mechanisms.md`) surfaces a mechanism choice with real tradeoffs |
| Forms Authentication | ASP.NET Core Identity, or JWT/OIDC via an external IdP | **redesign (DECISION)** | Session/cookie semantics, claims model, and SSO scope all change — this is a business-semantics change (guardrails.md §3), never a mechanical swap | `detection.md` §1 | Yes — `ARCHITECTURAL_DECISION_REQUIRED` at minimum, `HUMAN_DECISION_REQUIRED` if SSO/compliance scope changes |
| `web.config` (`<appSettings>`/`<connectionStrings>`) | `appsettings.json` + `IOptions<T>`/`IConfiguration` | **adapter-first** — introduce an `IConfiguration`-shaped adapter that reads from `web.config` today, swap the backing store later with zero call-site change | Secret values must never appear in the adapter's own tests/fixtures (guardrails.md §2) | `detection.md` §3 (Phase-A `find`, no value reads) | No |
| Session state, InProc mode | ASP.NET Core distributed session (`IDistributedCache`-backed) | **redesign (DECISION)** on the backing store; **adapter-first** on the call sites | InProc session ties session lifetime to a single worker process — any multi-instance/strangler topology forces a shared store; session payload types must be serializable for the chosen cache | `detection.md` §1 (`<sessionState mode="InProc"`, extend grep to `SessionState` in `web.config*`) | Yes — backing store (Redis / SQL Server / other `IDistributedCache` provider) is the same class of choice as database/scheduler tech (guardrails.md §3), never assumed |
| log4net / NLog | `Microsoft.Extensions.Logging` (`ILogger<T>`) | **adapter-first** — wrap `ILogger` around the existing sink initially (structured logging arrives later as its own step, DESIGN-BRIEF §2.4 "one axis at a time") | Log-format-dependent downstream tooling (alerting parsers) | `grep -rl "log4net\|NLog" --include=*.cs "$REPO"` | No |
| WCF (`.svc`, `[ServiceContract]`) | CoreWCF, gRPC, or REST/HTTP API — see per-binding feasibility below | **incremental (DECISION)** | Binding in use determines which targets are even viable; evidence must confirm bindings before either path is scoped | `detection.md` §2 | Yes — `ARCHITECTURAL_DECISION_REQUIRED`; protocol/technology choice, same class as scheduler tech (guardrails.md §3) |
| ASMX (`[WebService]`) | ASP.NET Core Web API (minimal API or controllers), or gRPC if the caller is internal-only | **replace** — no incremental path exists for ASMX | Every ASMX caller must be inventoried before cutover (no partial coexistence mechanism) | `detection.md` §3 | No (target *shape* is forced by ASMX's lack of an incremental path; the API contract itself may still need review) |
| `TransactionScope` / MSDTC-promoted distributed transactions | `System.Transactions` distributed-transaction support, or redesign to avoid ambient multi-resource transactions | **spike → redesign options** | Distributed-transaction promotion (multiple connections/resources under one ambient `TransactionScope`) has a materially different support story on modern .NET than net48 and is Windows/provider-dependent — confirm behavior on the actual target version before relying on it (verification point, not asserted fact) | `grep -rn "TransactionScope\|TransactionScopeOption" --include=*.cs "$REPO"` | Yes if the spike concludes promotion isn't reliably available — outbox/saga pattern is an architectural change, `ARCHITECTURAL_DECISION_REQUIRED` |
| `System.Web` coupling (`HttpContext.Current`, `IHttpModule`, `IHttpHandler`) | ASP.NET Core middleware/DI (`IHttpContextAccessor`, endpoint middleware) or an `IHttpContextAccessor`-shaped adapter in shared libraries | **adapter-first** in libraries that must multi-target; **replace** at the host boundary | `HttpContext.Current` (ambient static access) does not exist in `System.Web`-free code — every call site is a compile break on the modern TFM, not a runtime behavior change, so it is mechanically findable but not mechanically fixable | `detection.md` §9 pattern, extend: `grep -rn "HttpContext\.Current" --include=*.cs "$REPO"` | No |
| `.resx` resources / WebForms declarative globalization (`App_GlobalResources`, `meta:resourcekey`) | `.resx` + `IStringLocalizer<T>` (`.resx` files themselves are cross-target compatible) | **adapter-first** for `.resx` consumption; WebForms declarative binding has no ASP.NET Core equivalent and follows the WebForms strangler row | `.resx`/`ResourceManager` usage ports mechanically; the WebForms markup-level localization syntax does not | `find "$REPO" -iname "*.resx"` ; `grep -rl "meta:resourcekey\|GlobalResources\|LocalResources" "$REPO"` | No |
| `System.Drawing` / `System.Drawing.Common` (GDI+ image processing) | `System.Drawing.Common` (Windows-only hosting), ImageSharp, or SkiaSharp | **redesign (DECISION)** | `System.Drawing.Common` is Windows-only starting with .NET 6 (throws `PlatformNotSupportedException` off Windows) — this is a hosting-platform constraint, not a style preference; confirm target .NET version's exact behavior as a spike if the version is unconfirmed | `grep -rln "System\.Drawing" --include=*.cs "$REPO"` | Yes — cross-platform hosting ambition drives the choice; `ARCHITECTURAL_DECISION_REQUIRED` |

## WCF binding feasibility (per-binding, feeds the WCF Decision Register entry)

The full per-binding CoreWCF feasibility table (`basicHttpBinding`/`wsHttpBinding`/`netTcpBinding`/
`netNamedPipeBinding`/MSMQ/duplex/WS-AtomicTransaction/WSDL, each with a confidence level) lives in
`wcf-asmx.md` §2 "CoreWCF — practical support matrix" — not duplicated here. MSMQ-integration
bindings additionally route through `workload-mechanisms.md`'s QUEUE-DRIVEN options, since a
queue-backed WCF service is a messaging-workload migration, not a synchronous-endpoint one.

## `TransactionScope`/MSDTC spike checklist

Before the mapping table's MSDTC row is trusted for a given capability, the spike must confirm,
against the **actual** target .NET version and OS:

| Question | Why it matters |
| --- | --- |
| Does the capability's `TransactionScope` ever span more than one connection/resource in the same ambient transaction? | Single-connection `TransactionScope` usage never needs distributed-transaction promotion — no spike required, the mapping table row does not apply |
| Is the target host confirmed Windows? | Distributed-transaction promotion on modern .NET is Windows-specific; a Linux/container target forces the redesign path regardless of version |
| Which resource managers are involved (SQL Server only, or SQL Server + MSMQ/another RM)? | Cross-RM promotion has narrower support than same-RM multi-connection promotion |
| What .NET version is actually pinned for this host? | Distributed-transaction behavior changed between early .NET Core/5 and later releases — cite the version, don't generalize from "modern .NET" |

A spike that cannot confirm all four rows in the affirmative resolves to the redesign path
(outbox pattern, saga, or single-resource-per-transaction refactor), never to "assume it works."

## `HttpContext.Current` elimination pattern

For shared libraries that must multi-target `net48;<bmf_target_framework>` (Ordering rule 3)
while still touching ambient HTTP context, the mechanical shape is:

1. Define an abstraction the library depends on instead of the static accessor — e.g. an
   `ICurrentRequestAccessor` with just the members the library actually calls (user identity,
   correlation id, a handful of headers), never the full `HttpContext` surface.
2. On `net48`, implement it as a thin wrapper over `HttpContext.Current`.
3. On the modern TFM / ASP.NET Core host, implement it over `IHttpContextAccessor` (registered
   as a singleton per ASP.NET Core convention) or over the new host's own ambient-context
   mechanism (background services have none — callers there must pass context explicitly, which
   is often the point at which "ambient access" itself is flagged as a bug to fix, not preserve).
4. Call sites depend on the abstraction, not on either concrete implementation — this is the same
   adapter-first shape as the `web.config` and logging rows above, applied to `System.Web`.

This makes the *finding* mechanical (`detection.md` §9, `HttpContext\.Current` grep) while the
*fix* stays a design task sized per library, not a bulk find-and-replace.

## Ordering rules

1. **Framework-version floor first, as its own axis.** If a project targets below .NET Framework
   4.7.2, raise it to 4.7.2 or 4.8 *while still net48* before any SDK-style conversion or
   multi-targeting — later tooling and the widest modern-.NET API-compatibility surface assume a
   4.7.2+ baseline. This is a separate diff from SDK-style conversion and from any TFM change
   (DESIGN-BRIEF §2.4: one axis of change at a time).
2. **SDK-style conversion while still on .NET Framework.** Converting a legacy (non-SDK-style)
   `.csproj` to SDK-style **without changing `TargetFramework`** is a distinct, low-risk,
   mechanical step — it changes only the project-file format (implicit includes, simplified
   `PackageReference`), not the runtime. Sequence it before any TFM change so "project format" and
   "runtime version" are never one diff. Detected via `detection.md` §6.
3. **Multi-targeting as the bridge.** Shared/domain libraries multi-target
   `net48;<bmf_target_framework>` in one `.csproj` once SDK-style. Legacy WebForms/WCF/Windows
   Service hosts keep consuming the `net48` build while new hosts consume the modern build from
   the same source — zero behavioral drift, because it's the same compiled logic under two TFMs
   (conditional compilation only where an API genuinely differs, e.g. `System.Web` types).
4. **Migrate libraries before applications**, in this order: **utilities → domain → data access →
   integrations → services → web.** A library still on `net48`-only blocks every consumer above it
   in this chain; a library that's multi-targeted or already on the modern TFM unblocks its
   consumers independently. `bmf-dependencies` encodes this as a `TECHNICAL` dependency-type edge
   (library → consumer) in the DAG (DESIGN-BRIEF §7) — a hard dependency the scheduler enforces,
   not a scheduling suggestion.
5. **One axis of change at a time, always.** Runtime migration → prove behavior (differential
   tests, `testing-recipes.md`) → stabilize → architectural modernization → infrastructure
   modernization. Never combine, in one change, a runtime move with an ORM change, a database
   change, a UI rewrite, or a hosting-model change (DESIGN-BRIEF §2.4). This governs every row of
   the mapping table above: a WebForms strangler slice does not also swap EF6 for EF Core in the
   same story.

## API compatibility triage

Every legacy API/pattern surfaced by `detection.md` sorts into one of two buckets before it
reaches the backlog. This triage itself is mechanical (tool/grep output classified against the
lists below); only the **semantic** bucket needs a human plus differential tests.

**Mechanical — safe to automate, no behavior change expected:**

| Change | Why it's mechanical |
| --- | --- |
| `packages.config` → `PackageReference` | Structural project-file rewrite; package versions unchanged |
| Non-SDK-style → SDK-style `.csproj` (no TFM change) | File-format-only change (`detection.md` §6) |
| `System.Data.SqlClient` → `Microsoft.Data.SqlClient` namespace swap | Same API shape; Microsoft's own migration guidance treats this as a rename in the large majority of call sites |
| `web.config` key names carried into the `IConfiguration` adapter | Keys and values pass through unchanged; only the read mechanism changes (adapter-first row above) |
| Analyzer/codefix-flagged API renames (Roslyn upgrade analyzers) | Tool-verified 1:1 replacement, no semantic delta |

**Semantic — needs differential tests + human judgment, behavior can change:**

| Change | Why it's semantic |
| --- | --- |
| `BinaryFormatter` removal | No safe automatic replacement — a new serializer changes the wire/storage format itself |
| `Thread.Abort()` removed entirely | No replacement API exists; cancellation must be redesigned around `CancellationToken` |
| `AppDomain` isolation removed | No AppDomains on modern .NET; plugin/isolation boundaries must be redesigned (`AssemblyLoadContext` or separate processes) |
| .NET Remoting removed entirely | No in-process replacement; callers must move to gRPC/HTTP, which changes the contract |
| EF6 → EF Core LINQ translation differences | Client-vs-server evaluation and translation rules differ; same LINQ query can return different rows (`testing-recipes.md` "EF6-vs-EF-Core generated SQL") |
| Globalization mode (NLS vs ICU) string comparison/sort | Default string comparison/casing can silently diverge by .NET version and OS — verify as a spike per target platform, don't assume parity |
| WCF duplex/transaction-flow binding features | No CoreWCF equivalent for some binding-level features regardless of which target is chosen |
| `TransactionScope` distributed-transaction promotion | Version/platform-dependent (see mapping table row above) — confirm via spike, not assumed equivalent |

Everything in the mechanical bucket may be batched into one mechanical-refactor story per project.
Everything in the semantic bucket gets its own characterization + differential-test gate
(`testing-recipes.md`) before the story implementing it can close — it never rides along inside a
mechanical-bucket story.
