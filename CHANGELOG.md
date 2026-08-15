# Changelog

All notable changes to BMF (Brownfield Modernization Framework) are documented here.
Format: [Keep a Changelog](https://keepachangelog.com); versioning: [SemVer](https://semver.org).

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
- .NET Technology Pack (`bmf-pack-dotnet`) with 7 references: deterministic detection
  signatures, component migration map, workload→mechanism options, testing recipes
  (differential harness for net48 legacy processes, WebForms postback replay), plus
  high-risk-domain depth for WCF/ASMX, data access (EF6→EF Core), and hosting/deployment.
