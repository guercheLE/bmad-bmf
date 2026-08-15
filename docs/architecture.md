# BMF Architecture

Version 0.1.0 · Expands [MODULE-SPECIFICATION.md §10](MODULE-SPECIFICATION.md#10-code-intelligence-layer).
Where this document conflicts with [DESIGN-BRIEF.md](DESIGN-BRIEF.md), the brief wins.

## 1. System overview

BMF is a stateful orchestrator driving a gated state machine over a persistent artifact store,
backed by a deterministic code-intelligence layer that does the digesting so agents don't have
to. Four architectural components, each with a distinct trust level:

```
┌──────────────────────────────────────────────────────────────────────┐
│ ORCHESTRATOR                                                          │
│  ┌────────────────┐  ┌─────────────────┐  ┌────────────────────────┐ │
│  │ Workflow engine │  │ Context engine  │  │ Delegation engine      │ │
│  │ state machine,  │  │ manifests, lazy │  │ hierarchical dispatch, │ │
│  │ gates, recovery │  │ resolution      │  │ result contract        │ │
│  └────────────────┘  └─────────────────┘  └────────────────────────┘ │
└───────────────┬──────────────────────────────────────┬───────────────┘
                │ writes/reads refs                     │ delegates to
                ▼                                        ▼
┌───────────────────────────────┐         ┌──────────────────────────────┐
│ ARTIFACT STORE / REGISTRY      │         │ AGENTS (ephemeral, bounded)  │
│ index.json, sequences, locks,  │◄────────│ recon analysts, architects,  │
│ canonical artifact files       │  reads  │ planners, migration-dev      │
└───────────────┬─────────────────────────┴──────────────────────────────┘
                │ populated by                          ▲ meaning, not facts
                ▼                                        │
┌───────────────────────────────┐         ┌──────────────────────────────┐
│ CODE-INTELLIGENCE LAYER        │────────►│ EVIDENCE STORE                │
│ fs/sln/csproj parsing, AST,    │  facts  │ EVID-nnnnn, provenance,       │
│ LSP, markup, git, SQL, tests   │         │ confidence, redactions        │
└───────────────┬─────────────────────────┴──────────────────────────────┘
                │
                ▼
┌───────────────────────────────┐
│ DETERMINISTIC SCHEDULER +      │  no LLM in the loop — pure functions
│ VALIDATORS                     │  over artifact/model JSON
└───────────────────────────────┘
```

The governing division of labor (DESIGN-BRIEF §10, MODULE-SPECIFICATION.md §2 principle 5):

> **Facts → deterministic tools. Meaning → agents. Correctness → validators.**

- **Facts** are reproducible, provenance-bearing observations — the same repository state always
  produces the same fact. Never asked of an LLM.
- **Meaning** is interpretation that requires judgment — capability identification, risk
  narrative, migration strategy. Always an agent, always cited against evidence.
- **Correctness** is a checkable property of an artifact (DAG has no cycles, schedule respects
  wave barriers, backlog has no orphan retirement gaps). Always a deterministic validator, never
  an LLM self-assessment.

## 2. Orchestrator

The orchestrator is the only stateful component. It owns `manifest.json` (current state, active
wave, gate history, last-completed step) and drives the [state machine](DESIGN-BRIEF.md#4-lifecycle-state-machine)
end to end. Three internal engines, all thin — the heavy lifting lives in the layers below:

- **Workflow engine** — advances `DISCOVER → … → RETIREMENT`, evaluates gate results
  (`PASS | CONCERNS | FAIL`), routes `FAIL` and unrecoverable `CONCERNS` into RECOVERY. Gate
  mechanics: shared/gates.md (not yet authored; see MODULE-SPECIFICATION §16).
- **Context engine** — builds and hands out context manifests (`required`/`optional`/`excluded`
  artifact refs) per delegation; never assembles full-repository context. See
  [artifact-protocol.md §5](../skills/bmf-orchestrator/references/shared/artifact-protocol.md).
- **Delegation engine** — dispatches to authorized subagents only, hierarchically, no recursive
  spawning; enforces the return contract (structured findings block, references only). See
  [artifact-protocol.md §4](../skills/bmf-orchestrator/references/shared/artifact-protocol.md).

The orchestrator never edits canonical artifacts directly under concurrent load — it acquires
locks per the hierarchy in [artifact-protocol.md §6](../skills/bmf-orchestrator/references/shared/artifact-protocol.md#6-concurrency-rules-all-15-are-binding)
and never holds one across an LLM call.

## 3. Artifact store / registry

Persistence substrate for everything the orchestrator and agents produce. Registry at
`{bmf_output_folder}/registry/index.json`; canonical artifact files under
`{bmf_output_folder}/artifacts/`; full layout in
[output-tree.md](../skills/bmf-orchestrator/references/shared/output-tree.md).

The registry is the **only** path to canonical content:

- Resolves `ART-<FAMILY>-<seq>` → `{file, start_line, end_line}` (location is metadata, not
  identity — see [artifact-protocol.md §1](../skills/bmf-orchestrator/references/shared/artifact-protocol.md#1-identity)).
- Allocates sequence numbers centrally (`sequences.json`); agents propose, the registry assigns.
- Serializes writes: temp file → fsync → rename → registry update (atomic).
- Serves version checks for optimistic concurrency (`expected_version`).

Everything in §1–§14 of artifact-protocol.md applies without restatement here; this document
covers only where the registry sits in the larger system.

## 4. Code-intelligence layer

This is the layer this document exists to specify. It converts a legacy repository into
provenance-bearing **Evidence** (`EVID-nnnnn`, schema:
[evidence.schema.json](../skills/bmf-orchestrator/references/schemas/evidence.schema.json))
*before* any agent reasons about it. An agent that needs to know "does this project reference
System.Web?" runs a deterministic tool and gets a fact with a file/line citation — it does not
grep the file itself and assert a conclusion from memory.

### 4.1 Sub-layers

| Sub-layer | Extracts | v0.1 mechanism |
| --- | --- | --- |
| Filesystem/solution | `.sln` project list, folder topology | `dotnet sln list`, directory walk |
| Project/package | target framework(s), project refs, package refs | `dotnet list package`, `.csproj`/`packages.config` XML parse |
| AST-level structure | classes, methods, inheritance, call sites, WebForms controls/handlers, SQL string literals | pattern-based extraction (v0.1); full AST indexer is roadmap (§34 below) |
| LSP semantics | symbol references, type info, call hierarchy | invoked only where a language server is present in the environment; never required for v0.1 gates |
| Markup pipeline | `.aspx`/`.ascx`/`.master` directives, controls, event wiring; `.config` sections; `.asmx` service contracts | XML/regex extraction over markup files |
| Git history | file age, churn, authorship, last-modified | `git log`, `git blame` |
| SQL discovery | embedded SQL strings, stored-proc names, connection string *locations* (never values) | pattern search over source + config |
| Test discovery | existing test projects, frameworks, coverage signals | `.csproj` test-SDK detection, `dotnet test --list-tests` |

Each row lands typed evidence in the store with `source: {file, lines, tool}` and a
`confidence` (`high|medium|low`) per the schema. `observed: true` marks a direct extraction
(FACT); `observed: false` marks a derived/heuristic result (INFERENCE) — see
[epistemics.md](../skills/bmf-orchestrator/references/shared/epistemics.md) for the labeling
contract this feeds.

### 4.2 v0.1 concrete commands (.NET pack)

The full AST indexer and LSP client are **roadmap** (MODULE-SPECIFICATION §34, 0.3). Today,
`bmf-pack-dotnet` analysts run concrete deterministic commands/patterns — no LLM guessing at
structure:

```
# Solution & project inventory
dotnet sln <path>.sln list
dotnet list <path>.csproj package
dotnet list <path>.csproj reference
grep -R "TargetFramework" --include=*.csproj .

# Windows Services / WebForms / WCF / ASMX entry points
grep -RIl "class .*: *ServiceBase" --include=*.cs .
grep -RIl "protected override void OnStart" --include=*.cs .
find . -iname "*.aspx" -o -iname "*.ascx" -o -iname "*.master"
grep -RIl "CodeFile=\"" --include=*.aspx .
grep -RIl "\[ServiceContract\]\|\[WebMethod\]" --include=*.cs .
find . -iname "*.asmx"

# Legacy package management (pre-PackageReference) + config surface
find . -iname "packages.config"
grep -RIo "<package id=\"[^\"]*\"" **/packages.config
find . -iname "web.config" -o -iname "app.config"
grep -RIn "connectionString=" --include=*.config .   # location only; value → REDACTED

# ADO.NET / EF6 data access signals
grep -RIl "SqlCommand\|SqlConnection\|DbContext" --include=*.cs .

# Git provenance + test discovery
git log --follow --format="%ai %an" -- <file>
git log --since="2 years ago" --name-only --pretty=format: | sort | uniq -c | sort -rn
grep -RIl "Microsoft.NET.Test.Sdk" --include=*.csproj .
dotnet test <path>.csproj --list-tests
```

Each command's output is parsed into one or more `EVID-*` entries with `source.tool` set to the
literal command family (e.g. `"dotnet list package"`, `"grep:ServiceBase"`) so provenance
survives into the finding. Analyst briefs (`bmf-recon/references/analysts/*.md`, not yet
authored) own the per-signal mapping to evidence type; this document only fixes that the
commands are deterministic and shell/CLI-based in v0.1, not an LLM reading files freeform.

### 4.3 Evidence store

All sub-layer output converges on one store keyed by `EVID-<seq>`, per
[evidence.schema.json](../skills/bmf-orchestrator/references/schemas/evidence.schema.json).
Fields: `type` (source-reference / config-reference / markup-reference / sql-reference /
build-reference / git-history / test-reference / runtime-observation / tool-output), `claim`,
`confidence`, `observed`, `source {file, lines, tool}`, `redactions[]`. Evidence artifacts are
immutable once committed (artifact-protocol.md §2) and are the only allowed citation target for
FACT-labeled findings (epistemics.md). Secrets found during extraction are redacted at the
point of discovery — `redactions[]` records type + location, never the value
(see [guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md)).

### 4.4 Why deterministic-first

- **Reproducibility.** Same repo state → same evidence, independent of model, prompt, or run.
- **Token frugality.** A `dotnet list package` call costs no LLM tokens; an agent reasoning over
  raw file contents to reconstruct the same list does, repeatedly, per agent.
- **Auditability.** Every migration recommendation traces to an evidence ref with a file/line
  citation an engineer can open and verify (MODULE-SPECIFICATION §2 principle 6).
- **Bounded agent context.** Agents receive evidence refs via context manifests, not files;
  see [artifact-protocol.md §5](../skills/bmf-orchestrator/references/shared/artifact-protocol.md#5-context-manifests-lazy-loading).

## 5. Validators

Deterministic checks over artifact/model JSON — never an LLM self-grading its own output.
Validator families and what each one owns:

| Validator | Checks | Consumes |
| --- | --- | --- |
| Schema conformance | every artifact matches its `*.schema.json` | artifact files |
| DAG invariants | cycles, backward deps, missing deps, forward-only ordering | `.model/dependencies.json` |
| Schedule consistency | epic-split-across-waves, resource over-allocation, false barriers, avoidable serialization, idle-resource-while-ready-work | `.model/schedule.json` |
| Backlog completeness | "would executing this backlog actually retire the legacy system?" — orphan DB deps, jobless workloads, missing contract tests, uncharacterized capabilities, missing rollback/retirement items, assumed frontend | `.model/backlog.json` + capability map |
| Gate criteria | required artifacts present/approved before a transition | registry + gate record |
| Frugality | no whole-repository reads, no content-dump outputs, manifests used correctly | delegation logs |

Validators are pure functions over persisted JSON; they never call an LLM and never mutate the
artifact they check. A validator failing is itself evidence — it produces `blocking_findings` on
the gate record, per [DESIGN-BRIEF.md §5](DESIGN-BRIEF.md#5-gates).

## 6. Deterministic scheduler

`bmf-schedule.mjs` (in `skills/bmf-schedule/tools/`) is a pure function:
`(epics, tasks, dependencies, constraints, capacity) → (waves, dates, slack, critical path,
Gantt, burn-up)`. It never invents a date or reorders work the LLM didn't decompose; the LLM's
job stops at decomposition, estimates, and dependency typing (DESIGN-BRIEF §7). The scheduler is
covered in full by [scheduling.md](scheduling.md) — this document places it as the terminal
deterministic stage of the pipeline: Evidence → Backlog (LLM meaning) → DAG (LLM + validator) →
Schedule (deterministic only) → Validators (deterministic only).

## 7. End-to-end data flow

```
Legacy repo
   │  read-only, deterministic extraction
   ▼
Code-intelligence layer  ──►  Evidence store (EVID-*)
   │                              │ cited by
   ▼                              ▼
Orchestrator delegates  ──►  Agents (recon/arch/plan) ──►  Artifacts (ART-*, DRAFT→...→APPROVED)
   │ via context manifests                                    │
   │                                                           ▼
   │                                                   Backlog (EPIC/STORY/TASK/SPIKE/ENABLER)
   │                                                           │
   ▼                                                           ▼
Gate evaluation  ◄── Validators (schema/DAG/backlog/schedule)  Dependency DAG
   │ PASS/CONCERNS/FAIL                                        │
   ▼                                                           ▼
State machine advance                              bmf-schedule.mjs → waves/Gantt/schedule.json
```

Nothing in this flow lets an agent skip the deterministic layer: recon agents consume evidence
refs, not raw files; planners consume capability/dependency artifacts, not evidence directly;
the scheduler consumes `.model/*.json`, not artifacts. Each stage narrows and structures what
the next stage receives — the mechanism behind the frugality requirement in
[DESIGN-BRIEF.md §8](DESIGN-BRIEF.md#8-artifact-model--context-protocol-token-frugality-is-a-first-class-requirement).

## 8. Roadmap boundary

v0.1 ships the commands in §4.2 and the evidence schema; it does **not** ship a Roslyn or
tree-sitter AST indexer or an LSP client — those are 0.3 (MODULE-SPECIFICATION §34). Until then,
"AST-level structure" in §4.1 means pattern-based extraction (grep/regex/XML parse), explicitly
weaker than a real parse: it can miss constructs a compiler would catch (e.g. an event handler
wired in code-behind rather than markup) and analyst briefs must treat such gaps as `low`
confidence, not silently upgrade them. This boundary is load-bearing for scope — do not describe
v0.1 recon output as AST-derived.
