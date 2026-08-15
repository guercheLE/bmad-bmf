# .NET Technology Pack — Detection Signatures

Deterministic file/content signatures for legacy .NET Framework patterns (epistemics.md §6: facts
come from tools, never LLM guessing). Every signature is a **recipe**, not a finding: run the
command, and if it matches, the calling skill mints one `EVID-<seq>` (`evidence.schema.json`)
using the given `type`/`claim template`/`confidence`, then labels the finding FACT
(epistemics.md §1). This file supplies commands and templates only — it never executes them and
never allocates IDs itself (SKILL.md Guardrails).

All commands are read-only against the target repo root (`$REPO`, guardrails.md §1). Redact
secret **values**, never their locations (guardrails.md §2) — rows touching config content say
so explicitly. Where behavior varies by .NET/IIS/EF version, the row says so and the calling skill
raises a **Spike** rather than asserting a specific version's behavior (DESIGN-BRIEF §6, §11).

## 1. WebForms markup & controls

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| WebForms page/control/master | `find "$REPO" -iname "*.aspx" -o -iname "*.ascx" -o -iname "*.master"` | markup-reference | "N WebForms markup files found" | high |
| Page directive | `grep -l "<%@ Page" <aspx files>` | markup-reference | "`<file>` is a WebForms page (Page directive)" | high |
| User control directive | `grep -l "<%@ Control" <ascx files>` | markup-reference | "`<file>` is a WebForms user control" | high |
| Master Page directive | `grep -l "<%@ Master" <master files>` | markup-reference | "`<file>` is a WebForms master page" | high |
| Master Page nesting | `grep -l "MasterPageFile=" <master files>` (a `.master` referencing another `.master`, not just pages referencing masters) | markup-reference | "`<file>` nests inside another master page" | high |
| Server-side control tree | `grep -c "runat=\"server\"" <aspx/ascx files>` | markup-reference | "`<file>` has N runat=server elements" | high |
| Server control usage | `grep -oE "<asp:[A-Za-z]+" <aspx/ascx files> \| sort -u` | markup-reference | "`<file>` uses built-in server controls: <list>" | high |
| User/custom control registration | `grep -oE "<%@ Register[^%]*%>" <aspx/ascx/master files>` — `Src=` attribute = user control (.ascx-backed); `Namespace=`/`Assembly=` with no `Src=` = compiled custom control | markup-reference | "`<file>` registers a <user\|custom> control: <tag>" | high |
| ViewState, page/control vs app-wide | `grep -on "EnableViewState=\"[a-zA-Z]*\"" <aspx/ascx files>` (per-page/control) vs `grep -oE "<pages[^>]*enableViewState=\"[a-zA-Z]*\"" web.config*` (app-wide default) | markup-reference | "`<file>` sets EnableViewState=<value> <per-control\|app-wide>" | high |
| Partial postback / AJAX | `grep -rl "UpdatePanel\|ScriptManager" <aspx/ascx files>` | markup-reference | "`<file>` uses UpdatePanel/ScriptManager (partial postback)" | high |

ViewState is WebForms' core state-preservation model with no ASP.NET Core equivalent — every hit
is a **redesign-class** finding (`migration-map.md`), never a mechanical port. Record each
distinct master-page depth and control type rather than one "uses WebForms" fact.

## 2. Lifecycle, HTTP pipeline & IIS hosting

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| Global.asax app-lifecycle events | `grep -nE "Application_(Start\|End\|BeginRequest\|EndRequest\|Error\|AuthenticateRequest\|AuthorizeRequest)\|Session_(Start\|End)" Global.asax.cs` | source-reference | "`<file>:<line>` handles <event> at the application level" | high |
| HttpModule, classic vs integrated | `<httpModules>` under `<system.web>` (classic-mode style) vs `<modules>` under `<system.webServer>` (integrated mode) in web.config | config-reference | "`<file>` registers an HttpModule under <system.web\|system.webServer>" | high |
| HttpHandler, classic vs integrated | same pattern against `<httpHandlers>` (system.web) vs `<handlers>` (system.webServer) | config-reference | "`<file>` registers an HttpHandler under <system.web\|system.webServer>" | high |
| Classic/integrated compatibility shim | `grep -l "validateIntegratedModeConfiguration=\"false\"" web.config*` | config-reference | "`<file>` disables integrated-mode config validation (dual-pipeline back-compat)" | medium — confirms a classic-mode carryover; verify actual IIS application-pool pipeline mode out-of-band, it isn't recorded in web.config alone |
| Custom module/handler implementation | `grep -rnE "IHttpModule\|IHttpHandler" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` implements a custom HTTP module/handler" | high |
| Virtual directory / nested application | multiple `web.config` files at different repo depths, each with its own `<system.web>`/`<location path="...">` block in `applicationHost.config` if present | config-reference | "`<file>` marks a distinct IIS virtual directory/application boundary" | medium — confirm against actual IIS site bindings, not derivable from repo alone |
| URL rewrite rules | `grep -rl "<rewrite>" web.config*` | config-reference | "`<file>` defines IIS URL Rewrite rules" | medium — these often encode routing/redirect business logic; hand to the WebForms/strangler analysis, not just infra |

Every HttpModule/HttpHandler hit is a **thin adapter candidate** (DESIGN-BRIEF §2.5): locate and
re-host its logic as middleware/routing, never dismiss it as boilerplate. Classic pipeline mode
has no Kestrel/modern-hosting equivalent — a hosting-model Decision Register input, not a choice
made here.

## 3. Session state

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| Session-state mode | `grep -oE "<sessionState[^>]*mode=\"[A-Za-z]+\"" web.config*` | config-reference | "`<file>` configures sessionState mode=<InProc\|StateServer\|SQLServer\|Custom>" | high |
| Custom session provider | `grep -oE "customProvider=\"[^\"]*\"" web.config*` **and** matching `grep -rln "SessionStateStoreProviderBase" --include=*.cs "$REPO"` | source-reference | "`<file>` implements a custom session-state provider" | high |
| Session data usage in code | `grep -rn "Session\[" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` reads/writes Session state" | high |

Migration weight by mode: **InProc** couples the app to one server process — incompatible with
horizontal/cloud-native hosting, must become an explicit distributed cache. **StateServer** is
already out-of-process but a Windows-only ASP.NET State Service with no modern equivalent — same
redesign target as InProc. **SQLServer** externalizes to an `ASPState` database whose exact schema
differs by version — a **verification-point Spike**, not an assumed constant. **Custom** is
unknown until read — always raise a Spike (DESIGN-BRIEF §6 unknowns).

## 4. Authentication & membership

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| Forms Authentication | `grep -rl "<authentication mode=\"Forms\"" web.config*` | config-reference | "`<file>` configures Forms Authentication" | high |
| Forms Auth cookie issuance | `grep -rn "FormsAuthentication\.SetAuthCookie\|FormsAuthentication\.RedirectFromLoginPage" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` issues/redirects a Forms Auth cookie" | high |
| Windows Authentication | `grep -rl "<authentication mode=\"Windows\"" web.config*` | config-reference | "`<file>` configures Windows Authentication (IIS-integrated NTLM/Kerberos)" | high |
| Impersonation | `grep -rl "<identity impersonate=\"true\"" web.config*` | config-reference | "`<file>` runs under Windows identity impersonation" | high |
| Membership / Role / Profile provider | `grep -oE "<membership[^>]*defaultProvider=\"[^\"]*\"" web.config*` **and** `grep -rlE "<roleManager\|<profile" web.config*` | config-reference | "`<file>` configures a Membership/Role/Profile provider: <type>" | high |
| Custom membership/role provider class | `grep -rlE "MembershipProvider\|RoleProvider" --include=*.cs "$REPO"` | source-reference | "`<file>` implements a custom Membership/Role provider" | high |

The legacy Membership/Roles/Profile model (`aspnet_*` schema) has no direct modern equivalent —
ASP.NET Core Identity is a different data model. WebForms + Forms Auth + Membership is always a
**redesign-class identity migration**: a Decision Register candidate (`DEC-xxx`,
`HUMAN_DECISION_REQUIRED`), never a mechanical port.

## 5. WCF

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| Service file | `find "$REPO" -iname "*.svc"` | build-reference | "N .svc files found" | high |
| Service contract | `grep -rln "\[ServiceContract\]" --include=*.cs "$REPO"` | source-reference | "`<file>` declares a WCF ServiceContract" | high |
| Operation contract | `grep -rn "\[OperationContract\]" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` is a WCF operation" | high |
| Data contract | `grep -rln "\[DataContract\]" --include=*.cs "$REPO"` | source-reference | "`<file>` declares an explicit WCF DataContract" | high |
| Duplex / callback contract | `grep -rn "CallbackContract\s*=" --include=*.cs "$REPO"` **and** binding config using `wsDualHttpBinding` or duplex-capable `netTcpBinding` | source-reference | "`<file>:<line>` declares a duplex/callback contract" | medium — corroborate contract attribute with an actual duplex-capable binding in config |
| Binding configuration | `grep -rlE "basicHttpBinding\|wsHttpBinding\|netTcpBinding\|webHttpBinding\|netMsmqBinding\|wsDualHttpBinding" web.config* app.config*` | config-reference | "`<file>` configures WCF binding(s): <list>" | medium — enumerate which bindings; netTcpBinding/netMsmqBinding imply non-HTTP clients and raise migration risk |
| Service/operation behaviors | `grep -rlE "\[ServiceBehavior\]\|\[OperationBehavior\]" --include=*.cs "$REPO"` **and** `grep -rl "<behavior" web.config* app.config*` | source-reference | "`<file>` applies WCF service/operation behaviors (instancing, concurrency, faults)" | high |
| Transaction flow (WS-AtomicTransaction/MSDTC) | `grep -rn "TransactionFlow\|TransactionScopeRequired" --include=*.cs "$REPO"` **and** `grep -l "transactionFlow=\"true\"" web.config* app.config*` | source-reference | "`<file>:<line>` flows a distributed transaction across the WCF boundary" | high |
| Self-hosted service | `grep -rln "new ServiceHost" --include=*.cs "$REPO"` | source-reference | "`<file>` self-hosts a WCF ServiceHost" | high |

Duplex contracts and cross-service WS-AT transaction flow have no drop-in modern-.NET
equivalent — both are Spike-worthy Decision Register candidates (saga/compensation vs. gRPC
streaming vs. eliminate). `netMsmqBinding` implies a Windows-only queuing dependency, tracked
alongside §7's queue-listener signal.

## 6. ASMX

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| ASMX file | `find "$REPO" -iname "*.asmx"` | build-reference | "N .asmx files found" | high |
| Web service class | `grep -rln "\[WebService\]" --include=*.cs "$REPO"` | source-reference | "`<file>` is an ASMX WebService" | high |
| Web method | `grep -rn "\[WebMethod\]" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` is an ASMX WebMethod" | high |
| SOAP header usage | `grep -rn "\[SoapHeader\|SoapHeaderAttribute\]" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` declares/consumes a custom SOAP header" | high |

ASMX has no direct modern host equivalent — always a **replace**, never a strangler-in-place port
(`migration-map.md`). SOAP headers often carry auth tokens/correlation IDs outside the method
signature; record them so they aren't silently dropped in a REST rewrite.

## 7. Windows Services

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| ServiceBase implementation | `grep -rlE "class .*: *ServiceBase\|: *System\.ServiceProcess\.ServiceBase" --include=*.cs "$REPO"` | source-reference | "`<file>` implements ServiceBase" | high |
| Lifecycle hooks | `grep -nE "OnStart\|OnStop\|OnPause\|OnContinue" <file>` | source-reference | "`<file>:<line>` implements a service lifecycle hook" | high |
| Install-time registration | `grep -rlE "ServiceInstaller\|ServiceProcessInstaller" --include=*.cs "$REPO"` or a `ProjectInstaller.cs`/`.Designer.cs` pair | source-reference | "`<file>` registers install-time service metadata (name/account/start mode)" | high |
| Timer-driven trigger | `grep -nE "System\.Timers\.Timer\|System\.Threading\.Timer\|Quartz\|Hangfire" <file>` | source-reference | "`<file>:<line>` uses a timer/scheduler trigger" | high |
| Queue listener | `grep -nE "MSMQ\|MessageQueue\|RabbitMQ\|IModel\.BasicConsume\|ServiceBusClient" <file>` | source-reference | "`<file>:<line>` listens on a message queue" | high |
| Filesystem-event trigger | `grep -rln "FileSystemWatcher" --include=*.cs "$REPO"` | source-reference | "`<file>` reacts to filesystem change events" | high |
| Polling loop | `grep -nE "while\s*\(true\)\|Thread\.Sleep" <file>` **plus** a DB/API call in the same loop body | source-reference | "`<file>:<line>` runs a polling loop" | medium — require the accompanying I/O call as corroboration; `Thread.Sleep` alone is not sufficient |
| Long-running background work | `grep -nE "Task\.Run\|new Thread\(\|BackgroundWorker" <file>` | source-reference | "`<file>:<line>` spawns long-running background work" | medium |
| Windows platform coupling | `grep -rln "EventLog\.WriteEntry\|System\.Diagnostics\.EventLog" --include=*.cs "$REPO"` (Event Log) or `grep -rln "Microsoft\.Win32\.Registry\|RegistryKey" --include=*.cs "$REPO"` (Registry) | source-reference | "`<file>` couples to Windows <Event Log\|Registry>" | high |
| Workload-shape naming heuristics | `grep -nE "StateMachine\|IWorkflow\|Saga" <file>` (workflow shape) or class/method names matching `Purge\|Archive\|Cleanup\|Housekeeping` | source-reference | "`<file>` naming suggests <workflow\|housekeeping>" | low — INFERENCE; corroborate with actual control flow, not naming alone |

Install-time registration must be replaced by the new host's own mechanism (container entrypoint,
systemd unit, `Microsoft.Extensions.Hosting.WindowsServices`) — options, not prescribed here.
Event Log is a **foundation-wave** observability concern (DESIGN-BRIEF §2.2); Registry access is
a portability blocker weighted like GAC/COM in §10. Workload classification and candidate
mechanisms live in `workload-mechanisms.md` — this file only supplies raw signals.

## 8. Data access

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| EF6 DbContext | `grep -rln "System\.Data\.Entity\|: *DbContext" --include=*.cs "$REPO"` **and** `grep "EntityFramework" packages.config` version `6.x` | source-reference | "`<file>` is an EF6 DbContext" | high |
| EF6 ObjectContext (pre-DbContext) | `grep -rln ": *ObjectContext" --include=*.cs "$REPO"` | source-reference | "`<file>` uses the older EF ObjectContext API" | high |
| EDMX model file | `find "$REPO" -iname "*.edmx"` | build-reference | "N EDMX model files found" | high |
| EF Core (already migrated / mixed) | `grep -rl "Microsoft\.EntityFrameworkCore" --include=*.csproj "$REPO"` | build-reference | "`<file>` already references EF Core" | high |
| Raw ADO.NET | `grep -rlE "SqlConnection\|SqlCommand\|SqlDataReader" --include=*.cs "$REPO"` (no EF/Dapper markers in the same project) | source-reference | "`<file>` uses raw ADO.NET" | medium — check it isn't EF6's own provider internals |
| SQL Server driver package | `grep -rl "System\.Data\.SqlClient" --include=*.cs,*.csproj "$REPO"` vs `grep -rl "Microsoft\.Data\.SqlClient" --include=*.cs,*.csproj "$REPO"` | build-reference | "`<file>` uses <System.Data.SqlClient\|Microsoft.Data.SqlClient>" | high — which package is present is directly observable; whether specific APIs used are drop-in compatible across the two is project-specific and should be spiked, not assumed |
| Dapper | `grep -rl "Dapper" --include=*.csproj "$REPO"` **and** `grep -rnE "\.Query<\|\.Execute\(\|\.QueryFirstOrDefault" --include=*.cs "$REPO"` | source-reference | "`<file>` uses Dapper" | high |
| Embedded SQL strings | `grep -rnE "\"\s*(SELECT\|INSERT\|UPDATE\|DELETE)\s" --include=*.cs "$REPO"` | sql-reference | "`<file>:<line>` embeds a SQL string" | medium — classify stored-proc call vs inline statement |
| Stored procedure calls | `grep -rnE "CommandType\.StoredProcedure\|EXEC \|EXECUTE " --include=*.cs "$REPO"` | sql-reference | "`<file>:<line>` calls a stored procedure" | high |
| TransactionScope / MSDTC escalation risk | `grep -rln "TransactionScope" --include=*.cs "$REPO"`; escalation risk if the block opens **two or more distinct `SqlConnection`/resource types** (`grep -A20` around the hit) | source-reference | "`<file>:<line>` uses TransactionScope, <possible MSDTC escalation>" | medium — escalation is runtime-determined; confirm with a Spike, not asserted as certain |

A project may mix all of these (common in brownfield) — record each occurrence separately, never
collapse to a single "data access technology". EDMX/ObjectContext have no EF Core equivalent and
are always a rewrite to a Code First `DbContext`. A confirmed MSDTC escalation is a Decision
Register candidate (saga/outbox vs. eliminate), not a mechanical port.

## 9. SQL Server coupling (server-side objects)

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| SQL Agent job references | `grep -rlE "sp_add_job\|msdb\.dbo\.sysjobs\|sp_start_job" --include=*.sql "$REPO"` (also grep app code for `msdb.dbo.sp_start_job` calls) | sql-reference | "`<file>` references a SQL Agent job" | high |
| Linked servers | `grep -rlE "sp_addlinkedserver\|OPENQUERY\|OPENROWSET" --include=*.sql "$REPO"` | sql-reference | "`<file>` references a linked server" | high |
| Service Broker | `grep -rlE "CREATE QUEUE\|CREATE SERVICE\|sys\.service_queues" --include=*.sql "$REPO"` | sql-reference | "`<file>` defines a Service Broker queue/service" | high |
| SQLCLR assemblies | `grep -rlE "CREATE ASSEMBLY\|EXTERNAL NAME" --include=*.sql "$REPO"` | sql-reference | "`<file>` loads/calls a SQLCLR assembly" | high |
| Change Data Capture (CDC) | `grep -rlE "sys\.sp_cdc_enable_table\|cdc\.[a-zA-Z_]+_CT" --include=*.sql "$REPO"` | sql-reference | "`<file>` enables/reads Change Data Capture" | high |
| Extended/system stored procs | `grep -rlE "xp_cmdshell\|xp_regread\|sp_OA" --include=*.sql "$REPO"` (also app code calling these by name) | sql-reference | "`<file>` invokes an extended stored procedure with server-level side effects" | high |
| Baseline object inventory | `find "$REPO" -iname "*.sql"` | build-reference | "N .sql files found (procs/views/triggers baseline)" | high |

None of these are visible from application-code grep alone. If `.sql` files aren't checked in
(objects live only in the live database), that absence is itself a finding: raise a Spike
"extract SQL Server schema/object DDL" rather than concluding no coupling exists (DESIGN-BRIEF §6
unknowns). SQLCLR and `xp_` procs carry the same portability/security weight as COM/P-Invoke in
§10 — hidden .NET or shell execution reachable from T-SQL.

## 10. Packaging, build & deployment

| Signature | Detect via | Evidence type | Claim template | Confidence |
| --- | --- | --- | --- | --- |
| packages.config | `find "$REPO" -iname "packages.config"` | build-reference | "`<file>` uses packages.config (legacy package management)" | high |
| PackageReference (SDK-style) | `grep -l "<PackageReference" <csproj files>` | build-reference | "`<file>` already uses PackageReference" | high |
| Non-SDK-style csproj | `grep -L "Sdk=\"Microsoft.NET.Sdk\"" <csproj files>` (absence of the `Sdk=` attribute on the root `<Project>` element) | build-reference | "`<file>` is a legacy (non-SDK-style) project file" | high |
| COM interop reference | `grep -l "<COMReference" <csproj files>` | build-reference | "`<file>` references a COM component" | high |
| P/Invoke (native interop) | `grep -rn "DllImport" --include=*.cs "$REPO"` | source-reference | "`<file>:<line>` P/Invokes a native library" | high |
| GAC-sourced reference | `grep -rn "HintPath.*Windows\\\\Microsoft\.NET\\\\assembly\\\\GAC" <csproj files>` OR a `<Reference Include="...">` with no `HintPath` and no matching NuGet package | build-reference | "`<file>` references an assembly from the GAC" | medium — absence of HintPath is not conclusive alone; cross-check against packages.config/PackageReference lists |
| Unmanaged/native binary shipped in-repo | `find "$REPO" -iname "*.dll"` cross-checked against packages list (a `.dll` under `lib/`/`bin/` not resolvable to a known NuGet package) | build-reference | "`<file>` ships a native/unmanaged binary directly" | low — flag for manual confirmation |
| Custom MSBuild targets/props | `find "$REPO" -iname "*.targets" -o -iname "*.props"` | build-reference | "N custom MSBuild targets/props files found" | high |
| Custom MSBuild task / ordering override | `grep -rl "<UsingTask" <csproj/targets files>` (inline task) or `grep -rlE "AfterTargets=\|BeforeTargets=" <csproj/targets files>` (ordering) | build-reference | "`<file>` defines a custom task or overrides build ordering" | medium-high |
| Pre/post-build events | `grep -rlE "<PreBuildEvent>\|<PostBuildEvent>" <csproj files>` | build-reference | "`<file>` runs pre/post-build shell commands" | high — inspect command content for hidden dependencies (code generators, native tools) |
| Legacy setup/deployment project | `find "$REPO" -iname "*.vdproj" -o -iname "*.wixproj" -o -iname "Product.wxs"` | build-reference | "`<file>` is a legacy MSI setup/deployment project" | high |

SDK-style conversion is mechanical and low-risk, independent of runtime migration
(`migration-map.md` §"SDK-style while still on .NET Framework") — record it as its own fact, not
conflated with target-framework change. COM/GAC/native/P-Invoke hits are **portability risk**
flags for `bmf-architect`, often forcing a hosting-model Decision Register entry. Legacy setup
projects (VS Setup Projects are deprecated) push deployment-pipeline redesign into the
foundation-wave CI/CD concern (DESIGN-BRIEF §2.2), not a per-slice task.
