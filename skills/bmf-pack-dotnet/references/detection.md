# .NET Technology Pack — Detection Signatures

Deterministic file/content signatures for legacy .NET Framework patterns (epistemics.md §6: facts
come from tools, never LLM guessing). Every signature below is a **recipe**, not a finding: run
the command, and if it matches, the calling skill mints one `EVID-<seq>`
(`evidence.schema.json`) using the given `type`/`claim template`/`confidence`, then labels the
resulting finding FACT (epistemics.md §1). This file supplies commands and templates; it never
executes them and never allocates IDs itself (see SKILL.md Guardrails).

All commands are read-only, run against the target repo root (`$REPO`) exactly as the calling
skill's own guardrail requires (guardrails.md §1). Redact secret **values**, never their
locations (guardrails.md §2) — signatures that touch config content say so explicitly.

## 1. WebForms

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| WebForms page/control/master | `find "$REPO" -iname "*.aspx" -o -iname "*.ascx" -o -iname "*.master"` | markup-reference | "N WebForms markup files found" | high |
| Page directive | `grep -l "<%@ Page" <aspx files>` | markup-reference | "`<file>` is a WebForms page (Page directive)" | high |
| ViewState reliance | `grep -l "EnableViewState" <aspx files>` | markup-reference | "`<file>` sets EnableViewState" | high |
| Partial postback / AJAX | `grep -rl "UpdatePanel\|ScriptManager" <aspx files>` | markup-reference | "`<file>` uses UpdatePanel/ScriptManager (partial postback)" | high |
| Forms Authentication | `grep -rl "<authentication mode=\"Forms\"" web.config*` | config-reference | "Forms Authentication configured in `<file>`" | high |
| Forms Auth cookie issuance | `grep -rn "FormsAuthentication\.SetAuthCookie\|FormsAuthentication\.RedirectFromLoginPage" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` issues a Forms Auth cookie" | high |

WebForms + Forms Auth together are a **redesign-class** finding (`migration-map.md`): identity
model changes are business-semantics territory, not a mechanical port (guardrails.md §3) — hand
off as a DECISION candidate, don't propose a target here.

## 2. WCF

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| Service file | `find "$REPO" -iname "*.svc"` | build-reference | "N .svc files found" | high |
| Service contract | `grep -rln "\[ServiceContract\]" --include=*.cs "$REPO"` | source-reference | "`<file>` declares a WCF ServiceContract" | high |
| Operation contract | `grep -rn "\[OperationContract\]" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` is a WCF operation" | high |
| Binding configuration | `grep -rlE "basicHttpBinding\|wsHttpBinding\|netTcpBinding\|webHttpBinding" web.config* app.config*` | config-reference | "`<file>` configures WCF binding(s)" | medium — enumerate which bindings; netTcpBinding implies non-HTTP clients, raises migration risk |
| Self-hosted service | `grep -rln "new ServiceHost" --include=*.cs "$REPO"` | source-reference | "`<file>` self-hosts a WCF ServiceHost" | high |

## 3. ASMX

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| ASMX file | `find "$REPO" -iname "*.asmx"` | build-reference | "N .asmx files found" | high |
| Web service class | `grep -rln "\[WebService\]" --include=*.cs "$REPO"` | source-reference | "`<file>` is an ASMX WebService" | high |
| Web method | `grep -rn "\[WebMethod\]" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` is an ASMX WebMethod" | high |

ASMX has no direct modern host equivalent — always a **replace**, never a strangler-in-place port
(`migration-map.md`).

## 4. Windows Services

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| ServiceBase implementation | `grep -rlE "class .*: *ServiceBase\|: *System\.ServiceProcess\.ServiceBase" --include=*.cs "$REPO"` | source-reference | "`<file>` implements ServiceBase" | high |
| Lifecycle hooks | `grep -nE "OnStart\|OnStop" <file>` | source-reference | "`<file>:<line>` OnStart/OnStop body" | high |
| Timer-driven trigger | `grep -nE "System\.Timers\.Timer\|System\.Threading\.Timer\|Quartz\|Hangfire" <file>` | source-reference | "`<file>:<line>` uses a timer/scheduler trigger" | high |
| Queue listener | `grep -nE "MSMQ\|MessageQueue\|RabbitMQ\|IModel\.BasicConsume\|ServiceBusClient" <file>` | source-reference | "`<file>:<line>` listens on a message queue" | high |
| Polling loop | `grep -nE "while\s*\(true\)\|Thread\.Sleep" <file>` **plus** a DB/API call in the same loop body | source-reference | "`<file>:<line>` runs a polling loop" | medium — require the accompanying I/O call as corroboration; `Thread.Sleep` alone is not sufficient |
| Long-running background work | `grep -nE "Task\.Run\|new Thread\(\|BackgroundWorker" <file>` | source-reference | "`<file>:<line>` spawns long-running background work" | medium |
| Workflow/orchestration shape | `grep -nE "StateMachine\|IWorkflow\|Saga" <file>` | source-reference | "`<file>:<line>` suggests workflow/orchestration" | low — corroborate with control flow, not naming alone |
| Housekeeping naming | class/method names matching `Purge\|Archive\|Cleanup\|Housekeeping` | source-reference | "`<file>` naming suggests housekeeping" | low — INFERENCE, corroborate with what OnStart actually calls |

Workload classification (`SCHEDULED / EVENT-DRIVEN / QUEUE-DRIVEN / POLLING / LONG-RUNNING /
WORKFLOW / STARTUP-SHUTDOWN / HOUSEKEEPING`) and candidate mechanisms live in
`workload-mechanisms.md` — this file only supplies the raw signals.

## 5. Data access: EF6 vs ADO.NET vs Dapper

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| EF6 | `grep -rln "System\.Data\.Entity\|: *DbContext" --include=*.cs "$REPO"` **and** `grep "EntityFramework" packages.config` version `6.x` | source-reference | "`<file>` is an EF6 DbContext" | high |
| EF Core (already migrated / mixed) | `grep -rl "Microsoft\.EntityFrameworkCore" --include=*.csproj "$REPO"` | build-reference | "`<file>` already references EF Core" | high |
| Raw ADO.NET | `grep -rlE "SqlConnection\|SqlCommand\|SqlDataReader" --include=*.cs "$REPO"` (no EF/Dapper markers in the same project) | source-reference | "`<file>` uses raw ADO.NET" | medium — check it isn't EF6's own provider internals |
| Dapper | `grep -rl "Dapper" --include=*.csproj "$REPO"` **and** `grep -rnE "\.Query<\|\.Execute\(\|\.QueryFirstOrDefault" --include=*.cs "$REPO"` | source-reference | "`<file>` uses Dapper" | high |
| Embedded SQL strings | `grep -rnE "\"\s*(SELECT\|INSERT\|UPDATE\|DELETE)\s" --include=*.cs "$REPO"` | sql-reference | "`<file>:<line>` embeds a SQL string" | medium — classify stored-proc call vs inline statement |
| Stored procedure calls | `grep -rnE "CommandType\.StoredProcedure\|EXEC \|EXECUTE " --include=*.cs "$REPO"` | sql-reference | "`<file>:<line>` calls a stored procedure" | high |

A project may mix all three (common in brownfield) — record each occurrence separately; do not
collapse to a single "data access technology" per project.

## 6. Package management style

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| packages.config | `find "$REPO" -iname "packages.config"` | build-reference | "`<file>` uses packages.config (legacy package management)" | high |
| PackageReference (SDK-style) | `grep -l "<PackageReference" <csproj files>` | build-reference | "`<file>` already uses PackageReference" | high |
| Non-SDK-style csproj | `grep -L "Sdk=\"Microsoft.NET.Sdk\"" <csproj files>` (absence of the `Sdk=` attribute on the root `<Project>` element) | build-reference | "`<file>` is a legacy (non-SDK-style) project file" | high |

SDK-style conversion is a mechanical, low-risk step independent of runtime migration
(`migration-map.md` §"SDK-style while still on .NET Framework") — record it as its own fact, not
conflated with target-framework change.

## 7. GAC / COM / native dependencies

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| COM interop reference | `grep -l "<COMReference" <csproj files>` | build-reference | "`<file>` references a COM component" | high |
| P/Invoke (native interop) | `grep -rn "DllImport" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` P/Invokes a native library" | high |
| GAC-sourced reference | `grep -rn "HintPath.*Windows\\\\Microsoft\.NET\\\\assembly\\\\GAC" <csproj files>` OR a `<Reference Include="...">` with no `HintPath` and no matching NuGet package | build-reference | "`<file>` references an assembly from the GAC" | medium — absence of HintPath is not conclusive alone; cross-check against packages.config/PackageReference lists |
| Unmanaged/native binary shipped in-repo | `find "$REPO" -iname "*.dll" -newer "$REPO" 2>/dev/null` cross-checked against packages list (a `.dll` under `lib/`/`bin/` not resolvable to a known NuGet package) | build-reference | "`<file>` ships a native/unmanaged binary directly" | low — flag for manual confirmation |

Any hit here is a **portability risk** flag for `bmf-architect`: COM/GAC/native dependencies may
block cross-platform hosting entirely and often force a Decision Register entry on hosting model.

## 8. Custom MSBuild

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| Custom targets/props | `find "$REPO" -iname "*.targets" -o -iname "*.props"` | build-reference | "N custom MSBuild targets/props files found" | high |
| Custom inline task | `grep -rl "<UsingTask" <csproj/targets files>` | build-reference | "`<file>` defines a custom UsingTask" | high |
| Build-order overrides | `grep -rlE "AfterTargets=\|BeforeTargets=" <csproj/targets files>` | build-reference | "`<file>` overrides MSBuild target ordering" | medium |
| Pre/post-build events | `grep -rlE "<PreBuildEvent>\|<PostBuildEvent>" <csproj files>` | build-reference | "`<file>` runs pre/post-build shell commands" | high — inspect command content for hidden dependencies (code generators, native tools) |

## 9. IIS configuration

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| IIS modules/handlers | `grep -rlE "<system\.webServer>" web.config*` | config-reference | "`<file>` configures IIS modules/handlers" | high |
| Custom HTTP module/handler | `grep -rnE "IHttpModule\|IHttpHandler" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` implements a custom HTTP module/handler" | high |
| URL rewrite rules | `grep -rl "<rewrite>" web.config*` | config-reference | "`<file>` defines IIS URL Rewrite rules" | medium — these often encode routing/redirect business logic; hand to the WebForms/strangler analysis, not just infra |
| Application pool / hosting hints | `grep -rlE "applicationHost\.config|<location path=" "$REPO"` | config-reference | "`<file>` carries IIS host-level configuration" | medium |

IIS-specific config that encodes behavior (URL rewrite, custom modules/handlers) feeds the
routing-strangler boundary work in `bmf-strategy`; pure hosting config (app pool identity,
bindings) feeds `bmf-architect`'s hosting-model options, never a forced decision.
