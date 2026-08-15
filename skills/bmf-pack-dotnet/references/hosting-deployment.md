# .NET Technology Pack — Hosting & Deployment Migration

Deepens `detection.md` §1/§9 (WebForms, IIS config) and `migration-map.md`'s adapter-first
config row. Covers the **hosting shell** move (IIS classic pipeline → ASP.NET Core hosting),
the **configuration ecosystem** move (`web.config` → `appsettings.json`/environments/Data
Protection), **Windows Service** redeployment, **strangler routing topologies**, and
**deployment safety** mechanics. Consumed by `bmf-recon` (IIS/config analysts),
`bmf-strategy`/`bmf-architect` (hosting-model Decision Register entries), and `bmf-implement`
(cutover/rollback runbooks). This file never runs commands or writes evidence itself — it
supplies signatures, options tables, and mechanics the calling skill executes and cites
(SKILL.md Guardrails). Facts below are cited against current Microsoft Learn documentation;
anything that varies by IIS/.NET version is marked **spike** rather than asserted.

## 1. Hosting model options (Decision Register material)

None of the rows below is a recommendation — hosting model is `ARCHITECTURAL_DECISION_REQUIRED`
at minimum (guardrails.md §3), `HUMAN_DECISION_REQUIRED` when Windows-integrated auth or a
compliance-mandated topology is in scope.

| Option | Mechanism | Best fit | Constraints |
| --- | --- | --- | --- |
| IIS in-process (ANCM in-process) | App runs inside the IIS worker process (`w3wp.exe`); ANCM manages lifecycle via WAS. Default since ASP.NET Core 3.0 | Lowest-friction port from a classic IIS-hosted app; best perf of the IIS options (no loopback proxy hop) | One app per app pool (in-process requires app-pool isolation); no single-file-executable publish (ANCM must load the app DLL into the existing process) |
| IIS out-of-process (Kestrel behind ANCM) | ANCM proxies to a separate Kestrel process over a random loopback port; ANCM still manages process start/restart | Needed when in-process constraints don't fit (single-file deploy, or isolating from `w3wp.exe` crashes) | Extra proxy hop (loopback adapter); ANCM does not forward HTTPS — traffic to Kestrel is HTTP even if IIS received HTTPS |
| Kestrel behind a non-IIS reverse proxy (nginx/Apache/cloud LB/App Gateway) | Kestrel self-hosted, fronted by infra outside IIS entirely | Linux/cross-platform targets, cloud-native topologies, containers without IIS at all | No IIS-specific features (ANCM, IIS auth modules, IIS-level URL Rewrite) — every classic-pipeline dependency (§1 below) must already be replaced |
| Windows Service (`AddWindowsService`/`UseWindowsService`, Kestrel self-hosted) | `Microsoft.Extensions.Hosting.WindowsServices` package; app runs as a native Windows Service, not under IIS at all | Direct 1:1 replacement shell for a legacy `ServiceBase`-hosted API, or any app that must survive without IIS/WAS | No IIS auth integration; TLS/cert binding is the app's own responsibility (Kestrel endpoint config), not IIS's |
| Containers (Kestrel in Docker/K8s, no IIS) | Kestrel self-hosted inside a container image; ingress/orchestrator handles routing | Cloud-native target architecture, horizontal scale-out | Largest single jump from classic IIS hosting — every IIS-specific dependency (§1 below) plus Windows-only interop (`System.Drawing.Common`, COM, DPAPI-without-DP-shared-store) must be resolved first |

### Constraints that recur across every non-IIS-in-process option

| Concern | Legacy (IIS classic pipeline) | Modern constraint | Note |
| --- | --- | --- | --- |
| Windows-integrated auth (NTLM/Negotiate/Kerberos) | IIS Windows Authentication module, transparent to the app | Requires the `Microsoft.AspNetCore.Authentication.Negotiate` package (works with Kestrel directly) **or** HTTP.sys hosting, which has native Windows-auth support; IIS out-of-process can still delegate to IIS's own Windows Auth module | Containers/non-Windows hosts cannot use IIS's module or HTTP.sys — Negotiate middleware is the only path, and it still requires a domain-joined host or Kerberos delegation setup |
| TLS/certificate handling | IIS certificate store + site binding (GUI/`appcmd`-managed) | Kestrel needs the cert configured explicitly (`appsettings.json` endpoint config, a `.pfx` path, a cert-store thumbprint, or a Key Vault-backed loader) — no implicit IIS binding | Cert rotation becomes an app-config/redeploy concern unless a hot-reloadable cert source is used |
| Virtual directories / sub-applications | One IIS site hosts several apps at different paths, each its own app pool | ASP.NET Core has no native virtual-directory concept; the closest equivalents are `UsePathBase()` (single app answering under a path prefix) or one process per path stitched together by a reverse proxy (§4) | A solution with many IIS virtual directories under one site is itself a routing-topology decision, not a mechanical config port |

### Classic-pipeline features needing explicit replacement

| Legacy (`system.webServer`) | Modern replacement | Note |
| --- | --- | --- |
| Custom `IHttpModule`/`IHttpHandler` (`detection.md` §9) | ASP.NET Core middleware (`app.Use(...)`) | Not a mechanical port — module event-pipeline ordering (`BeginRequest`/`AuthenticateRequest`/...) has no 1:1 middleware equivalent; re-derive intended behavior per module, don't transliterate stage names |
| IIS URL Rewrite (`<rewrite>` in `web.config*`) | `Microsoft.AspNetCore.Rewrite` middleware, or rules moved into the reverse proxy layer (§4) | `detection.md` §9 already flags this as behavior-bearing, not pure infra — treat every extracted rule as a characterization target |
| Output caching module | `Microsoft.AspNetCore.OutputCaching` / `ResponseCaching` middleware | Cache-key and vary-by semantics must be re-specified; not inferred from the old module config alone |
| `<customErrors>`/`httpErrors` | `UseExceptionHandler()` / `UseStatusCodePages()` | |
| IIS Compression module | `ResponseCompression` middleware | |
| Windows Authentication module | Negotiate middleware, or HTTP.sys hosting | See constraints table above |

### Detection signatures

| Signature | Detect via | Evidence type | Confidence |
| --- | --- | --- | --- |
| Explicit hosting model pin | `grep -rl "AspNetCoreHostingModel" *.csproj` or `grep -rn "hostingModel=" web.config*` | build-reference / config-reference | high |
| ANCM handler present (already-migrated marker) | `grep -rl "AspNetCoreModuleV2\|aspNetCore processPath" web.config*` | config-reference | high |
| Windows-integrated auth in use | `grep -rl "<authentication mode=\"Windows\"" web.config*` | config-reference | high |
| IIS virtual-directory / sub-application entries | `grep -rlE "applicationHost\.config|<application path=\"/[^\"]+\" applicationPool=" "$REPO"` | config-reference | medium — confirm against actual IIS site bindings, not just file presence |
| Cert binding at the IIS level (no app-level TLS config) | absence of any Kestrel endpoint/cert config in code **and** presence of `<binding protocol="https"` in `applicationHost.config`/site export | config-reference | medium — inventory item, not a blocking finding |

## 2. Configuration ecosystem migration

| Legacy | Modern | Strategy |
| --- | --- | --- |
| `web.config` `<appSettings>`/`<connectionStrings>` | `appsettings.json` + `IOptions<T>`/`IConfiguration` | **adapter-first** — see `migration-map.md`'s config row; not repeated here |
| `Web.{Config}.config` XDT transforms (`Web.Debug.config`, `Web.Release.config`) | `appsettings.{Environment}.json` + `ASPNETCORE_ENVIRONMENT` | Per-environment **files**, not per-environment **transforms of one file** — the mental model changes from "patch the base" to "layer on top of the base"; every XDT `<xdt:Transform>` rule needs an explicit equivalent entry, not an automatic conversion |
| Developer-machine secrets inline in `web.config` | `dotnet user-secrets` (dev-only, never committed) | Mechanical for local dev; does not address production secrets |
| Production secrets in `web.config`/deployed config files | Managed secret store — options, never a single answer: Azure Key Vault (`AddAzureKeyVault`), AWS Secrets Manager, HashiCorp Vault, orchestrator-native secrets (K8s Secrets, App Service app settings) | Secret-store choice carries real operational tradeoffs (vendor lock-in, rotation model, access-control surface) — Decision Register candidate when the target hosting option (§1) doesn't already force one (e.g. K8s target strongly implies K8s Secrets as the mechanical default, still worth recording as a decided option rather than assumed) |

### `machineKey` → Data Protection (critical during strangler coexistence)

Legacy `<machineKey validationKey="..." decryptionKey="...">` backs Forms Authentication ticket
encryption, ViewState MAC, and any `MachineKey.Protect`/`Unprotect` call. ASP.NET Core replaces
this entirely with the **Data Protection** API — there is no `<machineKey>` element on the
modern side. This is the single highest-risk config item in a strangler cutover: if the legacy
app and the modern app are **both live and both need to read the same auth cookie** (a user
authenticated by legacy hitting a modern-hosted route, or vice versa), their crypto must be
compatible for the whole coexistence window, not just at cutover.

Two Microsoft-documented paths (confirmed current, Microsoft Learn):

| Path | Mechanism | When to use |
| --- | --- | --- |
| Legacy-side redirect | Install `Microsoft.AspNetCore.DataProtection.SystemWeb` into the ASP.NET Framework app (**requires .NET Framework 4.5.1+**). It inserts `<machineKey compatibilityMode="Framework45" dataProtectorType="...">` into `web.config`, routing the legacy app's own Forms Auth/ViewState/`MachineKey.Protect` calls through the Data Protection stack instead of the classic algorithm | The legacy app itself needs to start producing/consuming Data-Protection-compatible payloads, independent of any modern app yet existing |
| Shared key ring (System.Web Adapters) | Both apps call `AddDataProtection().SetApplicationName("<same-name>").PersistKeysToFileSystem(<shared path>)` (or another shared store — UNC share, Redis, Azure Blob) with an **identical application name and key repository**; the legacy app additionally installs `Microsoft.AspNetCore.SystemWebAdapters.FrameworkServices` and sets `<machineKey compatibilityMode="Framework45" dataProtectorType="Microsoft.AspNetCore.DataProtection.SystemWeb.CompatibilityDataProtector, Microsoft.AspNetCore.DataProtection.SystemWeb" />` | The strangler-coexistence case: an auth cookie (or protected payload) issued by one app must validate on the other, for as long as both are live |

Facts to hold as high-confidence (Microsoft Learn, `aspnet/core` docs) and constraints that
follow from them:

- The key repository backing store **must be durable and reachable by every instance of both
  apps** — local filesystem persistence alone breaks the moment either app runs on more than one
  instance (farm/scale-out), which is the normal case during a coexistence window.
- Default key lifetime is 90 days with automatic rolling; a key that expires or is revoked while
  both apps still depend on it invalidates any payload protected under it. Treat key-ring
  lifecycle as a **shared operational concern** for the whole coexistence window, not something
  either app manages independently — document who owns key-ring maintenance in the Migration
  Slice.
- `SetApplicationName` must match **exactly** on both sides; a mismatch silently produces
  non-interoperable keys with no error at startup — this is a common, hard-to-diagnose coexistence
  bug and worth an explicit integration test (`testing-recipes.md`), not just a config review.
- Exact package/API surface for the ASP.NET Framework side depends on targeting **.NET Framework
  4.5.1 or later** — confirm the legacy app's actual target (`detection.md` §1's framework-version
  signals) before committing to this path; below 4.5.1 the redirect package cannot install at all
  (**spike** if the legacy target is unconfirmed or below 4.6).

## 3. Windows Service deployment

| Legacy | Modern | Note |
| --- | --- | --- |
| `ServiceBase`-derived class, `ServiceInstaller`/`ServiceProcessInstaller` (`InstallUtil.exe`) | Worker Service template + `Microsoft.Extensions.Hosting.WindowsServices` package, `builder.Services.AddWindowsService()` (or `.UseWindowsService()` on `HostBuilder`) | `AddWindowsService`/`UseWindowsService` sets the host lifetime to `WindowsServiceLifetime`, sets content root to `AppContext.BaseDirectory` (the legacy `GetCurrentDirectory()` pattern breaks under a service — it resolves to `C:\Windows\System32`), and enables Event Log logging with the app name as source |

Installer/registration mechanism is an operational choice, not an architectural one — present as
options, no forced Decision Register entry unless the target environment mandates a specific
mechanism (e.g. an existing MSI-based fleet-deployment pipeline):

| Mechanism | Fit | Constraints |
| --- | --- | --- |
| `sc.exe create` / PowerShell `New-Service` (scripted) | Matches the legacy registration style most closely; easiest to script in CI/CD | Manual per-host execution unless wrapped in a deployment script |
| MSI (WiX or similar installer project) | Familiar to teams already shipping MSI installers for the legacy service; supports upgrade/rollback semantics natively | Extra build tooling (WiX toolset); heavier than scripted registration for simple cases |
| winget / package-manager-based install | Fits fleets already standardized on winget for software distribution | Requires a winget manifest and a distribution feed; less common for internal line-of-business services |
| Orchestrated/scripted (Ansible, Chef, DSC, Azure DevOps release pipeline) | Fits teams whose whole deployment estate is already IaC-managed | Adds Windows Service registration as one more managed resource type in the existing tool, not a new one |

Detection signature: `grep -rl "ServiceInstaller\|ServiceProcessInstaller" --include=*.cs "$REPO"`
(source-reference, high) and `find "$REPO" -iname "*.wxs"` (build-reference, high, WiX installer
projects) — both feed the "what registers this service today" inventory before any of the above
options are proposed.

**Service account / gMSA.** Legacy services commonly run as `LocalSystem`, `NetworkService`, a
dedicated domain/local account, or (in AD environments) a **group Managed Service Account
(gMSA)**. The modern service needs the same class of decision, not a default: `LocalSystem`/
`NetworkService` carry more privilege than most services need; a dedicated account or gMSA
requires **"Log on as a service" rights** (`secpol.msc` → Local Policies → User Rights
Assignment) granted explicitly before the service will start. This is a security-posture choice
— flag for Decision Register when the legacy account model is being changed (e.g. moving off a
domain account with broad privilege toward a scoped gMSA), not when the account is carried
forward unchanged.

Event Log note: `AddWindowsService` only creates a new Event Log source automatically if the
running account has permission to create one; without administrator rights on first run, source
creation fails and Event Log logging is silently disabled (warning only) — provision the source
in the deployment script, don't rely on first-run auto-creation in production.

## 4. Strangler routing topologies (Decision Register material)

Routing mechanism is `ARCHITECTURAL_DECISION_REQUIRED` — the boundary between "still legacy" and
"already modern" is a strangler-mode decision (DESIGN-BRIEF §2.1), and every topology below
still requires the shared Data Protection key ring (§2) if auth cookies must validate across
both sides; routing technology does not change that requirement.

| Topology | Mechanism | Session affinity | Auth-cookie sharing | Constraints |
| --- | --- | --- | --- | --- |
| IIS ARR + URL Rewrite in front | Legacy IIS site proxies to the legacy app pool for unmigrated paths, to the modern backend (IIS out-of-process or a separate Kestrel host) for migrated paths | ARR's own affinity cookie (`ARRAffinity`) | Requires §2's shared key ring regardless; cookie domain/path must be common to both backends for the browser to present it to whichever side ARR routes to | Keeps the legacy IIS site as the single public entry point — least DNS/cert churn during the strangler window |
| YARP reverse proxy | New .NET reverse proxy (`Yarp.ReverseProxy`) sits in front, routes to legacy IIS and modern backends by path/host rule | Built-in session affinity per cluster (cookie-based `SessionAffinityConfig`, pluggable policy) | Same §2 requirement | Config-driven routing (`IProxyConfigProvider`) supports hot-reload of routes/weights without redeploying the proxy — useful for §5 rollback |
| Load-balancer / API-gateway path routing (F5, nginx, Azure App Gateway/Front Door) | Infra-layer path-based rules route to legacy vs modern backend pools | Vendor-specific (cookie or IP-hash affinity, if offered) | Same §2 requirement; LB is outside the .NET stack so key-ring config is entirely the two apps' responsibility | No app-layer routing code to maintain; routing changes go through infra change control instead of app deploys |
| Cloud-native path routing (Azure App Service path mapping, API Management) | Platform-native path/route rules in front of separately-hosted legacy and modern apps | Platform-specific | Same §2 requirement | Tied to the specific cloud platform's routing feature set; least portable of the options |

Virtual-directory-style legacy layouts (§1's sub-application constraint) map most directly onto
path-based rules in any of the above — each former IIS virtual directory becomes one routing
rule pointing at either the still-legacy backend or the newly-migrated one, which is why the
routing-topology decision and the hosting-model decision (§1) are usually made together, not
independently.

## 5. Deployment safety

| Mechanism | What it does | Applies to |
| --- | --- | --- |
| Side-by-side install | New app pool/site (IIS) or new service/container instance runs alongside the legacy one, on a different port/binding, for a coexistence window before traffic is routed to it | All hosting options (§1) |
| Health checks | `Microsoft.Extensions.Diagnostics.HealthChecks` + `MapHealthChecks("/healthz")`; the routing layer (§4) or IIS/orchestrator polls it before sending live traffic | All hosting options; required before any topology in §4 sends real traffic to the modern side |
| Warm-up | IIS: Application Initialization module (`applicationHost.config`, app pool Start Mode `AlwaysRunning`) issues a startup request to avoid first-request latency. Containers/K8s: readiness probe gates traffic until warm-up completes, same intent | Reduces cold-start latency spikes right after a side-by-side cutover |

Rollback mechanics differ by topology — record the specific mechanism per capability's Migration
Slice, not a generic "we can roll back" statement:

| Topology | Rollback mechanic | Speed |
| --- | --- | --- |
| IIS ARR / URL Rewrite | Flip the rewrite rule's target back to the legacy backend | Near-instant, no redeploy |
| YARP | Update cluster destination weights/config (hot-reloadable via `IProxyConfigProvider`) | Near-instant, no redeploy |
| LB/API-gateway path routing | Repoint the LB/gateway rule to the legacy backend pool | Fast, but goes through infra change control, not app deploy |
| Windows Service | Previous version's binaries kept in a side-by-side version folder; `sc.exe config <name> binPath= <old path>` or a scripted swap-back, then restart the service | Requires a service restart — brief downtime unless run in an active/passive pair |
| Containers/K8s | Redeploy the previous image tag (the side-by-side install *is* the rollback target until the old deployment is scaled to zero) | Fast if the old deployment/replica set was kept warm, not deleted |

Every rollback mechanic above assumes the shared Data Protection key ring (§2) was never
narrowed to modern-only during the window being rolled back — if key-ring sharing was removed as
part of the cutover, rollback also requires restoring it, and that dependency belongs in the same
runbook, not discovered mid-incident.
