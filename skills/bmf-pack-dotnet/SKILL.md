---
name: bmf-pack-dotnet
description: Loads .NET Framework → modern .NET modernization intelligence for BMF phase skills — deterministic detection signatures (WebForms/WCF/ASMX/Windows Services/EF6/ADO.NET/Dapper/packages.config/GAC/COM/MSBuild/IIS), the canonical legacy-to-modern migration mapping table, workload-classification-to-mechanism options, per-endpoint WCF/ASMX replacement options, IIS hosting/deployment mechanics, SQL Server Testcontainer + differential testing recipes, and the EF6-to-EF-Core/ADO.NET data-access migration catalog. Use when the user requests 'load the .NET pack', 'detect WebForms/WCF/ASMX', 'classify this Windows Service workload', 'map EF6 to EF Core', 'how do I test this with Testcontainers', 'pick a WCF replacement', 'plan the IIS hosting cutover', or when bmf-recon/bmf-characterize/bmf-strategy/bmf-architect/bmf-implement/bmf-validate need .NET Framework Technology Pack guidance for a .NET target.
---

# .NET Technology Pack

## Overview

`bmf-pack-dotnet` is BMF's first **Technology Pack** (DESIGN-BRIEF §1) — a reference-only
knowledge base for `.NET Framework → modern .NET` migrations (WebForms, ASP.NET, Windows
Services, WCF/ASMX, ADO.NET/EF6, IIS, SQL Server). It is not a phase skill: it has no gate, no
lifecycle state, and no artifacts of its own (`module-help.csv`: phase `anytime`, no
preceded-by/followed-by). Other BMF skills **consult** it during recon, characterization,
strategy, architecture, and implementation on .NET targets — it never runs standalone as a
program step, and it never touches the target repository or the `.migration/` output tree
itself. It only returns guidance text and reference paths; the **calling skill** is the one that
runs commands, mints evidence/artifacts, and writes output-tree content, using this pack's
recipes/tables as its source material (DESIGN-BRIEF §8 — token frugality, progressive
disclosure).

Seven references, loaded only for the step at hand:

| File | Content | Consulted by |
| --- | --- | --- |
| `references/detection.md` | Deterministic file/content signatures for legacy .NET patterns → evidence-entry recipes | `bmf-recon` analysts (dotnet, webforms, windows-service, database, integration, config-security) |
| `references/migration-map.md` | Canonical legacy → modern mapping table: target, strategy, risk, DECISION flags | `bmf-strategy` (strangler mode selection), `bmf-architect` (target/transitional architecture, ADRs) |
| `references/workload-mechanisms.md` | Workload class → candidate mechanism table (options, never a forced answer) | `bmf-recon` (windows-service analyst, classification), `bmf-strategy`/`bmf-architect` (Decision Register) |
| `references/wcf-asmx.md` | Per-endpoint WCF/ASMX inventory dimensions, CoreWCF/gRPC/REST/keep-on-legacy options, contract-preservation and SOAP-fault-mapping strategy, client migration sequencing | `bmf-recon` (integration analyst), `bmf-strategy`/`bmf-architect` (Decision Register), `bmf-characterize`/`bmf-implement` (contract tests) |
| `references/hosting-deployment.md` | IIS→ASP.NET Core hosting options, `web.config`→`appsettings.json`/Data Protection (machineKey coexistence), Windows Service redeployment, strangler routing topologies, deployment/rollback mechanics | `bmf-recon` (dotnet/config-security analysts), `bmf-strategy`/`bmf-architect` (hosting-model Decision Register), `bmf-implement` (cutover/rollback runbooks) |
| `references/testing-recipes.md` | SQL Server Testcontainer specifics, legacy-process differential orchestration, WebForms/Windows-Service characterization and shadow-mode recipes | `bmf-characterize` (characterization planning), `bmf-implement` (differential test execution), `bmf-validate` (shadow-mode discrepancy findings, promotion decisions) |
| `references/data-access.md` | EF6→EF Core behavioral difference catalog, `System.Data.SqlClient`→`Microsoft.Data.SqlClient` migration, TransactionScope/MSDTC redesign options, stored-procedure mapping, dual-write/reconciliation mechanics | `bmf-characterize` (what to characterize before touching a DbContext), `bmf-implement` (differential test authoring), `bmf-architect` (transaction-strategy Decision Register) |

## On Activation

Resolve `{bmf-skills-root}` first: the directory holding all `bmf-*` skills — `{project-root}/.claude/skills` (Claude Code installs), `{project-root}/_bmad/bmf` (module-directory hosts), or `skills/` in the source repository.

1. **Load config.** Read `{project-root}/_bmad/config.yaml` and `config.user.yaml` (root level
   and `bmf` section); fall back to `{bmf-skills-root}/config.yaml`; sensible defaults if
   missing (`bmf_target_framework` default `net10.0` — DESIGN-BRIEF §14). This pack's mapping
   and mechanism tables treat `bmf_target_framework` as the modern-side default; a caller may
   override it per capability.
2. **Verify preconditions.** No phase gate applies (`anytime`, precondition-free). If invoked
   with a `path`, do a cheap existence check only — `.sln`/`.csproj` present — to confirm this
   pack is applicable; never scan file contents (that is `bmf-recon`'s inventory job, not this
   skill's). If invoked with no `path` (pure reference lookup, e.g. "how do I map EF6"), skip
   this check entirely.
3. **Detect intent and route.** Match args/keywords against the table below and load only the
   matching reference file(s) — never all seven unless the request is genuinely general
   (`load-pack` with no further args: return this Overview's table of contents and ask what's
   needed, rather than dumping every file).

| Keywords in args | Route to |
| --- | --- |
| detect, signature, webforms, windows service, `ServiceBase`, ef6, ado.net, dapper, packages.config, PackageReference, gac, com, native, msbuild, iis, web.config | `./references/detection.md` |
| migrat, map, strangler, multi-target, sdk-style, forms auth, log4net, appsettings | `./references/migration-map.md` |
| workload, scheduled, polling, worker service, quartz, hangfire, masstransit, temporal, cronjob, azure function, webjob, durable | `./references/workload-mechanisms.md` |
| wcf, asmx, soap, corewcf, grpc endpoint, service contract, wsdl, soap fault, svc, webmethod | `./references/wcf-asmx.md` |
| hosting, deployment, ancm, kestrel, windows service deployment, machinekey, data protection, virtual directory, yarp, arr, url rewrite, rollback, warm-up, health check, gmsa | `./references/hosting-deployment.md` |
| test, testcontainer, differential, characterization, golden master, sql server, postback, shadow mode | `./references/testing-recipes.md` |
| ef6 to ef core, dbcontext, lazy loading, cascade delete, groupby translation, sqlclient migration, provider factory, dataset, transactionscope redesign, stored procedure mapping, dual-write, reconciliation | `./references/data-access.md` |
| none / generic "load the pack" | this file's table of contents only |

## Guardrails

- **Read-only and stateless.** This skill never modifies the target repository, never writes
  under `{bmf_output_folder}`, and never allocates artifact IDs (`registry.allocate`) — it hands
  the calling skill recipes and tables; the caller is the one that executes commands, produces
  `EVID-*`/`ART-*` entries, and persists them (artifact-protocol.md §1, §4; guardrails.md §1).
- **Never prescribes** a frontend technology, a single scheduler/worker/messaging technology, or
  a database engine change (guardrails.md §3). `migration-map.md`, `workload-mechanisms.md`,
  `wcf-asmx.md`, `hosting-deployment.md`, and `data-access.md` present evidenced **options**;
  anything with architectural or business-semantics weight (Forms Auth redesign, WCF replacement
  protocol, hosting/routing topology, MSDTC redesign, workload mechanism with real tradeoffs) is
  flagged for a Decision Register entry (`decision.schema.json`) — this pack drafts the options
  list, the calling skill (typically `bmf-architect`) is the one that creates `DEC-xxx`, with
  `status` one of `HUMAN_DECISION_REQUIRED` / `ARCHITECTURAL_DECISION_REQUIRED`, never `DECIDED`.
- Every detection signature names its evidence type from `evidence.schema.json`'s enum and a
  confidence level — the calling skill still labels findings FACT/INFERENCE per epistemics.md §1;
  this pack does not.

## Output

This skill closes no phase and produces no gate. It returns, to the caller (skill or user):

```
SUMMARY: <which reference file(s) were loaded and why>
GUIDANCE: <the relevant table/recipe slice, or a pointer to the loaded file section>
```

Never `ARTIFACTS`, never `GATE` — those belong to the phase skill that consulted this pack, using
its own evidence/artifact/gate machinery over content this pack supplied.
