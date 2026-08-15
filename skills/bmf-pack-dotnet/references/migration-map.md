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
guardrails.md §3 before any backlog item may depend on the outcome).

## Mapping table

| Legacy | Modern target | Strategy | Risk factors | Evidence source | Decision Register? |
| --- | --- | --- | --- | --- | --- |
| Domain / business logic (POCOs, services, no framework coupling) | Same code, retargeted | **multi-target** (`net48` + `bmf_target_framework`) | Low if already framework-agnostic; API surface differences (`System.Web`, `System.Configuration`) if coupled | `detection.md` §1–§9 (absence of framework coupling markers) | No |
| EF6 `DbContext` | EF Core `DbContext` | **incremental**, per-DbContext | LINQ translation differences, migrations history divergence, tracking/behavior differences (see `testing-recipes.md` "EF6-vs-EF-Core SQL") | `detection.md` §5 | No (mechanical, but each DbContext needs a differential-test gate before cutover) |
| WebForms (.aspx/.ascx/.master) | ASP.NET Core (Razor Pages/MVC, or a chosen SPA behind it) | **strangler** (routing mode, DESIGN-BRIEF §2.1) | Postback/ViewState semantics have no modern equivalent — must be characterized before port, not assumed; session-state coupling; UpdatePanel partial-postback flows | `detection.md` §1 | Frontend framework choice is `HUMAN_DECISION_REQUIRED` (guardrails.md §3) — the *strangler mechanism* (routing) is not a decision, the *rendering technology* is |
| `ServiceBase` Windows Service | Worker Service (`BackgroundService`) | **replace-host** — business logic in the `OnStart`/loop body moves into the new host's `ExecuteAsync`, host shell only is replaced | Duplicate-execution exposure during the coexistence window (guardrails.md §7 — idempotency/locking is a *prerequisite*, not a nice-to-have) | `detection.md` §4 | Only if the workload classification (`workload-mechanisms.md`) surfaces a mechanism choice with real tradeoffs |
| Forms Authentication | ASP.NET Core Identity, or JWT/OAuth via an external IdP | **redesign (DECISION)** | Session/cookie semantics, claims model, and SSO scope all change — this is a business-semantics change (guardrails.md §3: "async-vs-sync boundaries, retry semantics" analog for identity), never a mechanical swap | `detection.md` §1 | Yes — `ARCHITECTURAL_DECISION_REQUIRED` at minimum, `HUMAN_DECISION_REQUIRED` if SSO/compliance scope changes |
| `web.config` (`<appSettings>`/`<connectionStrings>`) | `appsettings.json` + `IConfiguration` | **adapter-first** — introduce an `IConfiguration`-shaped adapter that reads from `web.config` today, swap the backing store later with zero call-site change | Secret values must never appear in the adapter's own tests/fixtures (guardrails.md §2) | `detection.md` §3 (Phase-A `find`, no value reads) | No |
| log4net | `Microsoft.Extensions.Logging` (`ILogger<T>`) | **adapter-first** — wrap `ILogger` around the existing log4net sink initially (structured logging arrives later as its own step, DESIGN-BRIEF §2.4 "one axis at a time") | Log-format-dependent downstream tooling (alerting parsers) | source-reference: `grep -rl "log4net" --include=*.cs "$REPO"` | No |
| WCF (`.svc`, `[ServiceContract]`) | CoreWCF (same wire contract, minimal client impact) **or** gRPC/HTTP API (new contract, client-breaking) | **incremental (DECISION)** | `netTcpBinding`/duplex contracts have no CoreWCF equivalent — evidence must confirm which bindings are in use before either path is viable | `detection.md` §2 | Yes — `ARCHITECTURAL_DECISION_REQUIRED`; CoreWCF vs gRPC is a protocol/technology choice, same class as scheduler tech (guardrails.md §3) |
| ASMX (`[WebService]`) | ASP.NET Core Web API (or gRPC if the caller is internal-only) | **replace** — no incremental path exists for ASMX | Every ASMX caller must be inventoried before cutover (no partial coexistence mechanism) | `detection.md` §3 | No (target *shape* is forced by ASMX's lack of an incremental path; but the API contract itself may still need review) |

## SDK-style conversion while still on .NET Framework

Converting a legacy (non-SDK-style) `.csproj` to SDK-style **without changing
`TargetFramework`** is a distinct, low-risk, mechanical step — it changes only the project-file
format (implicit includes, simplified `PackageReference`), not the runtime. Sequence it *before*
any TFM change so "project format" and "runtime version" are never one diff (DESIGN-BRIEF §2.4:
one axis of change at a time). Detected via `detection.md` §6.

## Multi-targeting as a bridge

Shared/domain libraries can multi-target `net48;<bmf_target_framework>` in one `.csproj` once
SDK-style. This lets consumers migrate independently: legacy WebForms/WCF hosts keep consuming
the `net48` build while new hosts consume the modern build from the same source and package —
zero behavioral drift between the two, because it's the same compiled logic under two TFMs
(conditional compilation only where an API genuinely differs, e.g. `System.Web` types). This is
the primary bridge technique the Domain-layer mapping row above relies on.

## Migrate-libraries-before-apps ordering

Always retarget/port shared libraries (Domain, data-access, cross-cutting adapters) before the
applications (WebForms sites, WCF services, Windows Services) that consume them. A library still
on `net48`-only blocks every one of its consumers from moving; a library that's multi-targeted or
already on the modern TFM unblocks its consumers independently. `bmf-dependencies` encodes this as
a `TECHNICAL` dependency-type edge (library → consumer) in the DAG (DESIGN-BRIEF §7), not as a
scheduling suggestion — the scheduler enforces it like any other hard dependency.
