---
name: bmf-pack-dotnet
description: Loads .NET Framework → modern .NET modernization intelligence for BMF phase skills — deterministic detection signatures (WebForms/WCF/ASMX/Windows Services/EF6/ADO.NET/Dapper/packages.config/GAC/COM/MSBuild/IIS), the canonical legacy-to-modern migration mapping table, workload-classification-to-mechanism options, and SQL Server Testcontainer + differential testing recipes. Use when the user requests 'load the .NET pack', 'detect WebForms/WCF/ASMX', 'classify this Windows Service workload', 'map EF6 to EF Core', 'how do I test this with Testcontainers', or when bmf-recon/bmf-characterize/bmf-strategy/bmf-architect/bmf-implement need .NET Framework Technology Pack guidance for a .NET target.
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

Four references, loaded only for the step at hand:

| File | Content | Consulted by |
| --- | --- | --- |
| `references/detection.md` | Deterministic file/content signatures for legacy .NET patterns → evidence-entry recipes | `bmf-recon` analysts (dotnet, webforms, windows-service, database, integration, config-security) |
| `references/migration-map.md` | Canonical legacy → modern mapping table: target, strategy, risk, DECISION flags | `bmf-strategy` (strangler mode selection), `bmf-architect` (target/transitional architecture, ADRs) |
| `references/workload-mechanisms.md` | Workload class → candidate mechanism table (options, never a forced answer) | `bmf-recon` (windows-service analyst), `bmf-architect` (Decision Register) |
| `references/testing-recipes.md` | SQL Server Testcontainer specifics, legacy-process differential orchestration, characterization recipes | `bmf-characterize`, `bmf-implement` |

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
   matching reference file(s) — never all four unless the request is genuinely general
   (`load-pack` with no further args: return this Overview's table of contents and ask what's
   needed, rather than dumping every file).

| Keywords in args | Route to |
| --- | --- |
| detect, signature, webforms, wcf, asmx, windows service, `ServiceBase`, ef6, ado.net, dapper, packages.config, PackageReference, gac, com, native, msbuild, iis, web.config | `./references/detection.md` |
| migrat, map, strangler, multi-target, sdk-style, forms auth, log4net, appsettings | `./references/migration-map.md` |
| workload, scheduled, polling, worker service, quartz, hangfire, masstransit, temporal, cronjob, azure function, webjob, durable | `./references/workload-mechanisms.md` |
| test, testcontainer, differential, characterization, golden master, sql server, postback | `./references/testing-recipes.md` |
| none / generic "load the pack" | this file's table of contents only |

## Guardrails

- **Read-only and stateless.** This skill never modifies the target repository, never writes
  under `{bmf_output_folder}`, and never allocates artifact IDs (`registry.allocate`) — it hands
  the calling skill recipes and tables; the caller is the one that executes commands, produces
  `EVID-*`/`ART-*` entries, and persists them (artifact-protocol.md §1, §4; guardrails.md §1).
- **Never prescribes** a frontend technology, a single scheduler/worker/messaging technology, or
  a database engine change (guardrails.md §3). `migration-map.md` and `workload-mechanisms.md`
  present evidenced **options**; anything with architectural or business-semantics weight (Forms
  Auth redesign, WCF replacement protocol, workload mechanism with real tradeoffs) is flagged for
  a Decision Register entry (`decision.schema.json`) — this pack drafts the options list, the
  calling skill (typically `bmf-architect`) is the one that creates `DEC-xxx`, with `status` one
  of `HUMAN_DECISION_REQUIRED` / `ARCHITECTURAL_DECISION_REQUIRED`, never `DECIDED`.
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
