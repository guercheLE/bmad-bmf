# Changelog

All notable changes to BMF (Brownfield Modernization Framework) are documented here.
Format: [Keep a Changelog](https://keepachangelog.com); versioning: [SemVer](https://semver.org).

## [Unreleased]

### Changed
- Deepened the .NET Technology Pack (406 → 1,224 lines across 7 references): expanded
  detection signatures (session-state modes, HttpModules/Handlers, WCF bindings incl. MSMQ,
  EDMX, TransactionScope/MSDTC, SQL Agent/linked servers/Service Broker/CLR, GAC/COM/P-Invoke,
  custom MSBuild, IIS pipeline), full component migration map with ordering rules and
  mechanical-vs-semantic triage, workload classification signals + per-mechanism
  durability/retry/licensing tables, and concrete testing recipes (net48 legacy-process
  differential harness, WebForms `__VIEWSTATE`/`__EVENTVALIDATION` postback replay,
  SQL Server engine behavior list, shadow-mode seams).

### Added
- Three new pack references for high-risk domains: `wcf-asmx.md` (CoreWCF/gRPC/REST
  per-binding feasibility, contract preservation), `data-access.md` (EF6→EF Core behavioral
  difference catalog mapped to differential tests, SqlClient encryption defaults, MSDTC
  redesign options), `hosting-deployment.md` (IIS/ANCM/Kestrel/YARP strangler topologies,
  machineKey → Data Protection shared key ring for auth-cookie coexistence).

## [0.1.0] — 2026-08-15

Initial release.

### Added
- Module specification (34 sections) and authoritative design brief.
- BMad v6 module packaging: `skills/module.yaml` (code `bmf`), `module-help.csv`,
  `.claude-plugin/marketplace.json` for discovery-mode installs.
- Shared protocols (single source of truth): artifact protocol (registry, references,
  context manifests, 15 concurrency rules), epistemics (FACT/INFERENCE/RECOMMENDATION,
  Observed/Inferred/Proposed/Assumed/Validated), guardrails (read-only analysis, secret
  redaction, human-owned decisions, token frugality), output tree contract.
- 12 JSON Schemas: artifact-ref, evidence, capability, boundary, backlog-item (epic/story/
  task/spike/enabler consolidated), dependency, wave, milestone, gate, decision, unknown,
  schedule.
- Deterministic scheduler `bmf-schedule.mjs` (Node ≥ 18, zero dependencies): DAG validation
  (cycles, backward dependencies, epic atomicity, foundation-first order), sequential wave
  barriers, unlimited-capacity and resource-constrained modes, PERT durations, critical
  path, slack, Mermaid Gantt (executive + engineering), capability burn-up.
- Example fixtures `examples/fixtures/legacy-mini` (valid model + broken variant
  demonstrating validator rejection).
- 15 skills: bmf-setup, bmf-orchestrator, bmf-recon, bmf-characterize, bmf-strategy,
  bmf-architect, bmf-plan, bmf-dependencies, bmf-schedule, bmf-readiness, bmf-implement,
  bmf-validate, bmf-cutover, bmf-retire, bmf-pack-dotnet.
- Detailed documentation set under `docs/`.
