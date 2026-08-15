# BMF Agent Hierarchy

Expands [MODULE-SPECIFICATION.md §12](MODULE-SPECIFICATION.md#12-agent-hierarchy). BMF has no
persistent agent processes — "agents" are **role charters** (mission, authority, prohibitions)
materialized as bounded subagent invocations for the duration of one delegated task. This
document is the source of truth for what each role is for; it does not restate the mechanics of
delegation itself (see the shared references below).

## 1. How roles map onto BMad

- Each role's charter lives as a **delegation brief** — a short markdown file inside the
  producing phase skill's `references/` directory. Confirmed convention:
  `bmf-recon/references/analysts/*.md` holds the eight Reconnaissance briefs
  ([DESIGN-BRIEF.md §12](DESIGN-BRIEF.md#12-module-structure-bmad-v6-conventions--verified-against-bmad-builder)).
  Architecture, Planning, Scheduling, and Validation briefs follow the same pattern inside
  `bmf-architect/`, `bmf-plan/` + `bmf-dependencies/`, `bmf-schedule/`, and their respective
  gate-owning skills; `migration-dev`'s brief lives in `bmf-implement/references/`.
- A brief is **not** a persistent character — it is loaded once per delegation, executed as a
  subagent, and discarded. State lives in artifacts, not in the agent.
- The phase skill (via `migration-orchestrator`) builds a **context manifest** for each
  delegation — `required` / `optional` / `excluded` artifact refs + purpose — per
  [artifact-protocol.md §5](../skills/bmf-orchestrator/references/shared/artifact-protocol.md).
  The subagent resolves only the slices it needs; it never receives the repository or the whole
  artifact store.
- The subagent returns the structured findings block —
  `SUMMARY/FACTS/EVIDENCE/RISKS/RECOMMENDATIONS/OPEN QUESTIONS/ARTIFACTS/GATE` — per
  [artifact-protocol.md §4](../skills/bmf-orchestrator/references/shared/artifact-protocol.md).
  References out, never content dumps.
- Independent roles within a phase are classified `PARALLEL_SAFE | SEQUENTIAL | CONDITIONAL`;
  synthesis (one epic/architecture/schedule artifact per phase) waits for all required inputs.
- **Delegation is strictly one level deep below `migration-orchestrator`.** No specialist role
  spawns another specialist. `migration-dev` may invoke deterministic build/test tools, never
  another agent.

```mermaid
graph TD
  ORCH["migration-orchestrator"]
  ORCH --> RECON["Reconnaissance x8\nbmf-recon"]
  ORCH --> ARCHG["Architecture x5\nbmf-architect"]
  ORCH --> PLANG["Planning x5\nbmf-plan / bmf-dependencies"]
  ORCH --> SCHEDG["Scheduling x3\nbmf-schedule"]
  ORCH --> VALIDG["Validation x3\ngate-embedded in producing phase"]
  ORCH --> DEV["migration-dev\nbmf-implement"]
```

## 2. Global prohibitions (inherited, not repeated per role)

Every role below inherits, without restatement:
[guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md) §1 (analysis phases
are read-only — only `{bmf_output_folder}/` is written), §2 (never output a secret value), §3
(never prescribe frontend/scheduler/database technology — options + Decision Register only), §4
(every recommendation cites evidence), and
[epistemics.md](../skills/bmf-orchestrator/references/shared/epistemics.md) (label every finding
FACT/INFERENCE/RECOMMENDATION with CONFIDENCE; never convert an Unknown into fake certainty).
The tables below list only **role-specific** prohibitions beyond this baseline.

## 3. migration-orchestrator

| | |
| --- | --- |
| Mission | Drive the [state machine](../skills/bmf-orchestrator/references/state-machine.md) end to end: sequence phases, evaluate gates, hold `manifest.json`, route failures to RECOVERY, react to findings (e.g. an Unknown spawns a Spike, then re-enters the phase). |
| Inputs | `manifest.json`, gate artifacts, config (`_bmad/config.yaml` `bmf` section). |
| Outputs | Phase transitions, gate decisions, RECOVERY actions, delegation dispatch. |
| Delegates to | All six role groups below — the only role with delegation authority. |
| Must NOT | Delegate to a role not explicitly authorized for the current phase; skip a gate; activate the next wave before its milestone is `CLOSED` (transactional, [artifact-protocol.md §6](../skills/bmf-orchestrator/references/shared/artifact-protocol.md) rule 11); hold a registry lock while an LLM call is in flight (rule 8). |

## 4. Reconnaissance analysts — phase `bmf-recon`, gate RECON

| Role | Mission | Inputs | Outputs | Role-specific must NOT |
| --- | --- | --- | --- | --- |
| repository-analyst | Cheap static inventory first: solution/project tree, LOC, tech signatures, git history — before any specialist touches source. | Repo root (read-only), config. | `ART-SYSTEM` inventory (project list, target frameworks, references). | Assign business meaning to files — that is capability planning's job, not recon's. |
| dotnet-analyst | Characterize .NET Framework specifics: `.csproj`/`packages.config`, target frameworks, NuGet risk, obsolete APIs. | Repository inventory + relevant project files. | `ART-DOTNET` findings. | Modify project/package files. |
| webforms-analyst | Inventory the WebForms surface: `.aspx/.ascx/.master`, code-behind, ViewState usage, server controls, event handlers. | Markup-pipeline evidence, relevant files. | `ART-WEBFORMS` findings feeding capability boundaries. | Choose a replacement frontend framework. |
| windows-service-analyst | Characterize services/scheduled workloads: `ServiceBase` implementations, timers, cadence; classify workload (SCHEDULED/EVENT-DRIVEN/QUEUE-DRIVEN/POLLING/LONG-RUNNING/WORKFLOW/STARTUP-SHUTDOWN/HOUSEKEEPING). | Service projects, config, git history. | `ART-SERVICE` findings + candidate mechanism options (never a forced choice). | Select the final scheduler/worker technology. |
| database-analyst | Static SQL object discovery: tables, views, procs, triggers, ADO.NET/EF6 usage, schema coupling. | Repo-local SQL/EF artifacts only. | `ART-DB` findings + DB-coupling signal for risk scoring. | Connect to a live/production database without explicit user authorization; output connection-string values. |
| integration-analyst | Inventory external integrations: WCF/ASMX endpoints, HTTP clients, queues, SMTP, third-party APIs. | Config files, service references, call sites. | `ART-INTEGRATION` findings (contracts, endpoints, auth mechanism — redacted). | Output integration credentials/secrets. |
| test-analyst | Inventory existing automated tests and coverage gaps — feeds the test-gap term of the risk score. | Test projects, CI config. | `ART-TEST` findings (coverage map, gap list). | Execute or modify tests. |
| deployment-config-security-analyst | Inventory deployment topology (IIS, `web.config`/`app.config` transforms, hosting) and surface secret *locations* for redaction. | Config/deployment scripts. | `ART-DEPLOY` findings, secrets-redacted. | Output any secret value; modify config. |

## 5. Architecture agents — phase `bmf-architect`, gate ARCHITECTURE

| Role | Mission | Inputs | Outputs | Role-specific must NOT |
| --- | --- | --- | --- | --- |
| migration-architect | Synthesize target architecture options per capability/foundation area. | Capability map, boundary drafts, recon `ART-*`. | `ART-ARCH` options, ADRs, Decision Register entries for undecided tech. | Pick the final frontend/scheduler/DB technology — options + `DEC-xxx` only. |
| strangler-architect | Define per-capability strangler mode (routing / scheduling-ownership / capability) and the cutover boundary. | Capability boundaries, integration findings. | `ART-STRANGLER` strategy (routing rules, feature-flag/proxy points). | Implement routing code — design only. |
| data-architect | Design the data-access modernization approach honoring `bmf_database_strategy: preserve` default. | `database-analyst` findings, EF6 model. | `ART-DATA` architecture notes + `DEC-xxx` if schema evolution is proposed. | Prescribe a database engine change; alter schema. |
| integration-architect | Design target integration contracts (API/messaging) that preserve external contract behavior. | `integration-analyst` findings, existing WCF/ASMX contracts. | `ART-INTEGRATION-ARCH` contract specs + required contract tests. | Change external-facing contract semantics without a flagged Decision. |
| testing-architect | Design the characterization/integration/contract/differential/E2E test architecture (Testcontainers topology, fixture layout) per [DESIGN-BRIEF.md §3](DESIGN-BRIEF.md#3-testing-strategy). | `test-analyst` findings, capability list. | `ART-TESTARCH` plan (fixture conventions, infra requirements). | Substitute EF InMemory/SQLite for behavior-critical DB tests — a hard rule, not a preference. |

## 6. Planning agents — phase `bmf-plan` (+ `bmf-dependencies`), gates BOUNDARY/BACKLOG/DEPENDENCY

| Role | Mission | Inputs | Outputs | Role-specific must NOT |
| --- | --- | --- | --- | --- |
| capability-planner | Identify business and shared-enterprise capabilities from evidence; draft Migration Slice boundaries. | Architecture artifacts, recon findings. | Capability list + boundary drafts (`boundary.schema.json`). | Assert a capability with no evidence trail. |
| epic-planner | Convert capabilities/foundations into atomic Epics, incl. Wave-0 Enablers. | Capability artifacts, strangler strategy. | `EPIC-xxx` backlog items. | Create an epic that is not a genuine capability or foundation (never "convert all `.csproj`"). |
| story-planner | Decompose epics into Stories following the per-capability lifecycle (DISCOVER→...→RETIRE) with DoR/DoD. | Epic artifacts, testing architecture. | `STORY-xxx` items with DoR/DoD and rollback strategy. | Mark a story Ready without a rollback strategy. |
| task-planner | Decompose stories into Tasks — the DAG's leaf execution units. | Story artifacts. | `TASK-xxx` items. | Create a task spanning multiple capabilities or waves. |
| dependency-planner | Model typed dependency edges across all backlog levels; expand container deps to leaf tasks. | Full backlog item set. | Dependency-graph artifact (`dependency.schema.json` edges). | Use `sequence`/`dependency_rank` as the dependency mechanism (`depends_on` only, per [DESIGN-BRIEF.md §7](DESIGN-BRIEF.md#7-scheduling-model-deterministic-llm-never-invents-dates)); create a backward dependency (rejected, never silently repaired). |

## 7. Scheduling agents — phase `bmf-schedule`, gate SCHEDULE

| Role | Mission | Inputs | Outputs | Role-specific must NOT |
| --- | --- | --- | --- | --- |
| wave-planner | Propose wave-grouping candidates (Wave 0 = Foundation) honoring atomic-epic and forward-only constraints, as input to the deterministic scheduler. | Dependency graph, epic list, capacity config. | Draft wave assignment (input to `bmf-schedule.mjs`). | Assign final dates, slack, or critical path — exclusively the deterministic tool's output. |
| schedule-optimizer | Invoke `bmf-schedule.mjs` with LLM-produced estimates/constraints/resources to compute wave assignment, dates, slack, critical path (unlimited-capacity and resource-constrained modes), and scenario variants. | Decomposition, three-point estimates, resource needs, constraints. | `schedule.json`, executive + engineering Gantt (`.mmd`). | Hand-adjust a computed date/slack outside the tool — the LLM never invents dates. |
| critical-path-analyst | Narrate and risk-annotate the scheduler's critical path for executive/engineering reporting. | `schedule.json` critical path, risk scores. | Critical-path narrative in `reports/migration-plan.md`. | Recompute or override the critical path — reads deterministic output only. |

## 8. Validation agents — gate-embedded in the producing phase

These are distinct from `bmf-validate` (wave/milestone validation during IMPLEMENT, see
[implementation-lifecycle.md](implementation-lifecycle.md)): they close the ARCHITECTURE,
BACKLOG, and SCHEDULE gates of the phases above.

| Role | Mission | Inputs | Outputs | Role-specific must NOT |
| --- | --- | --- | --- | --- |
| architecture-validator | Check ARCHITECTURE gate criteria: every capability has target options; no undecided item silently defaulted; ADRs/`DEC-xxx` present where flagged. | Architecture artifacts. | ARCHITECTURE gate result (`gate.schema.json`). | Pass an architecture with a prescribed frontend/DB/scheduler choice absent a Decision Register entry. |
| backlog-validator | Answer the binding question from [DESIGN-BRIEF.md §11](DESIGN-BRIEF.md#11-epistemics--guardrails): if executed exactly as written, would the legacy system actually be retired? Detects orphan DB deps, jobless service workloads, integrations without contract tests, capabilities without characterization, stories without rollback, legacy components without retirement items, missing ADRs, assumed frontend. | Full backlog + dependency graph + architecture artifacts. | BACKLOG gate result. | Pass a backlog with any of the listed defects — FAIL blocks per [guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md) §8. |
| schedule-validator | Detect cycles, backward deps, epic split across waves, resource over-allocation, foundation-order violations, avoidable serialization, idle-resource-while-ready-work-exists, critical-path inconsistencies. | `schedule.json`, dependency graph. | SCHEDULE gate result. | Silently repair a detected defect — surface it and route to RECOVERY. |

## 9. migration-dev — phase `bmf-implement`

| | |
| --- | --- |
| Mission | Run the migration dev loop per task: characterize → implement → differential test → review → validate parity, one story/task at a time, inside an active wave. |
| Inputs | Story/task artifacts, characterization fixtures (`fixtures/<capability>/`), target architecture artifacts, patterns from `bmf-implement/references/patterns/*.md`. |
| Outputs | Modern implementation source, differential test results, `ART-IMPL` evidence. |
| Delegates to | None — leaf role. May invoke deterministic build/test tools directly, never another agent. |
| Must NOT | Touch source outside the active wave's assigned stories/tasks; disable or remove the legacy path before the story's retirement criteria are met ([guardrails.md](../skills/bmf-orchestrator/references/shared/guardrails.md) §7); skip differential testing against the legacy oracle; simultaneously change more than one migration axis (runtime, ORM, DB, UI, hosting) per [DESIGN-BRIEF.md §2](DESIGN-BRIEF.md#2-methodology-non-negotiable) rule 4. |

## 10. Write authority summary

| Phase group | May write to |
| --- | --- |
| Reconnaissance, Architecture, Planning, Scheduling, Validation | `{bmf_output_folder}/` only — artifacts, registry, reports. Source, config, and databases are read-only. |
| migration-dev | Source files strictly within the active wave's assigned stories/tasks, plus `{bmf_output_folder}/`. |
| migration-orchestrator | `manifest.json`, gate artifacts, registry (via the centralized allocator — never bypasses it). |

Everything above `migration-orchestrator`'s dispatch and below each role's mission is out of
scope for this document: gate mechanics are in
[gates.md](../skills/bmf-orchestrator/references/gates.md), the phase → skill → workflow map is
in [workflows.md](workflows.md), and the full skill list is in [skills.md](skills.md).
