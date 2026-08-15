# BMF — Brownfield Modernization Framework

**A [BMad Method](https://docs.bmad-method.org) community module for analyzing, planning,
scheduling, implementing, and validating large brownfield modernization and migration
programs — where the existing system is the source of truth and behavioral preservation is a
primary constraint.**

> Initial reference specialization: **.NET Framework → modern .NET** — WebForms, ASP.NET,
> Windows Services, WCF/ASMX, ADO.NET/EF6, IIS, legacy SQL Server. The framework itself is
> technology-neutral; .NET is its first Technology Pack, not its boundary.

BMF complements the official **BMM** (BMad Method) module — it does not duplicate or fork it.
BMM owns the general development lifecycle; BMF adds what large legacy migrations need:

| BMF capability | What it gives you |
| --- | --- |
| **Legacy reconnaissance** | Parallel specialist analysts (dotnet, WebForms, Windows Services, database, integrations, tests, config/security) producing evidence with file/line provenance — never architecture invented from names |
| **Characterization & differential testing** | The legacy system becomes an executable behavioral oracle: characterization tests, Testcontainers integration tests, golden masters, legacy-vs-modern differential comparison |
| **Capability-level strangler migration** | Business capabilities — not projects or layers — are the migration unit; routing, scheduling-ownership, and capability strangler modes |
| **Foundation-first planning** | Shared/enterprise concerns (logging, telemetry, config, auth, CI/CD, test harness, idempotency) migrate in Wave 0 before any business capability — enforced by the scheduler |
| **Dependency-aware wave planning** | Program → Wave → Epic → Story → Task backlog with typed dependencies, spikes, enablers, ADRs, and a Decision Register for choices that belong to humans |
| **Deterministic scheduling** | A zero-dependency Node tool validates the DAG (cycles, backward deps, epic atomicity, foundation order), computes critical path in two capacity modes, and generates Mermaid Gantt charts — LLMs never invent dates |
| **Milestone-gated execution** | Waves are sequential release units closed by transactional milestone barriers; epics and tasks parallelize freely *inside* waves |
| **Cutover & retirement** | Shadow → switch → observe cutover with duplicate-execution protection, and a retirement path for every legacy component — so the old system actually gets deleted |

## Design principles

1. **Behavioral equivalence over coverage %** — the test suite is the executable spec of the legacy system.
2. **Facts → tools; meaning → agents; correctness → validators** — deterministic parsing and scheduling; LLM reasoning only where it adds meaning.
3. **Evidence or it doesn't ship** — every recommendation cites repository evidence (FACT / INFERENCE / RECOMMENDATION + confidence).
4. **Humans own irreversible decisions** — frontend framework, scheduler tech, database targets: BMF produces evaluated options and Decision Register entries, never silent choices.
5. **Token/context frugality is binding** — agents exchange artifact *references*, not content; context manifests resolve only needed slices; no agent ever receives the whole repository. BMF is designed to be light on context where BMad workflows are traditionally heavy.

## Installation

```bash
npx bmad-method install \
  --directory . \
  --custom-source https://github.com/guerchele/bmad-bmf \
  --tools claude-code \
  --yes
```

Or interactively: run `npx bmad-method install`, answer **Yes** to "install from a custom
source", and provide this repository's URL. The module lands in `_bmad/bmf/` alongside your
other BMad modules. To include BMM as well, add `--modules bmm`.

## Quickstart

1. Install (above) and answer the setup prompts (output folder, target framework, frontend
   strategy — default `user-choice` keeps that decision human).
2. In your agent, start the program:

   > use the bmf-orchestrator skill on ./LegacySolution

3. The orchestrator walks the migration state machine, phase by phase, through quality gates:

   ```
   DISCOVER → ANALYZE → CHARACTERIZE → STRATEGIZE → ARCHITECT → BOUNDARIES → PLAN
     → DEPENDENCIES → SCHEDULE → READINESS → [per wave: IMPLEMENT → VALIDATE → MILESTONE]
     → CUTOVER → RETIREMENT
   ```

   Each phase is a skill you can also run directly (`bmf-recon`, `bmf-plan`, `bmf-schedule`, …),
   and every phase is resumable — state persists in `.migration/manifest.json`.
4. Outputs land in `.migration/` (configurable): current-state reports, capability map,
   architecture options, backlog (tasks live inside story files, BMad-style), decision
   register, `schedule.json`, and Mermaid Gantt charts.

### Try the scheduler standalone

```bash
node skills/bmf-schedule/tools/bmf-schedule.mjs examples/fixtures/legacy-mini/model --out /tmp/bmf-demo
```

```bash
node skills/bmf-schedule/tools/bmf-schedule.mjs examples/fixtures/legacy-mini/model-broken --check
```

The first produces a schedule + Gantt for a miniature migration program; the second
demonstrates the validator rejecting a backward cross-wave dependency and two cycles.

## The 15 skills

| Skill | Phase | Purpose |
| --- | --- | --- |
| `bmf-setup` | anytime | Module configuration |
| `bmf-orchestrator` | anytime | State machine, gates, delegation; start/resume/status |
| `bmf-recon` | discovery | Read-only legacy reconnaissance with evidence |
| `bmf-characterize` | discovery | Characterization / Testcontainers / golden-master strategy |
| `bmf-strategy` | planning | Capability map, migration boundaries, strangler strategy |
| `bmf-architect` | planning | Target & transitional architecture options + ADRs |
| `bmf-plan` | planning | Epics → stories (tasks as story checklists), spikes, enablers, DoR/DoD |
| `bmf-dependencies` | planning | Typed dependency DAG modeling + validation |
| `bmf-schedule` | planning | Deterministic waves, critical path, Mermaid Gantt |
| `bmf-readiness` | planning | Readiness gate before execution |
| `bmf-implement` | implementation | Wave execution: migration dev loop per task |
| `bmf-validate` | implementation | Wave validation + transactional milestone |
| `bmf-cutover` | implementation | Shadow → switch → observe ownership transfer |
| `bmf-retire` | implementation | Legacy retirement planning & verification |
| `bmf-pack-dotnet` | anytime | .NET Framework modernization Technology Pack |

## Documentation

- [Module specification](docs/MODULE-SPECIFICATION.md) — the 34-section contract
- [Design brief](docs/DESIGN-BRIEF.md) — authoritative design decisions
- [docs/](docs/) — architecture, state machine, artifact model, context protocol,
  concurrency, agents, skills, workflows, gates, backlog model, scheduling,
  implementation lifecycle, technology packs

## Status & contributing

Version 0.1.0 — specification, skills, schemas, deterministic scheduler, and the .NET pack
are in place; deterministic code-intelligence scripts and an AST/LSP indexer are on the
[roadmap](docs/MODULE-SPECIFICATION.md#34-roadmap). Issues and PRs welcome. Independent
community project by [@guerchele](https://github.com/guerchele); not an official BMad
project. License: [GPL-3.0](LICENSE).
