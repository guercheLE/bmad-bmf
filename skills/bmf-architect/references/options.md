# Architecture Options

Produce **evaluated options**, never a prescription, for the three dimensions BMF must not
decide alone (`guardrails.md` §3): frontend, worker/scheduler mechanism per workload class, and
database. Every option cites evidence; every gap becomes an `UNKNOWN-...` rather than an assumed
answer (`epistemics.md` §4).

## 1. Delegation (context manifest, parallel-safe)

Delegate the three dimensions in parallel to explicitly authorized subagent roles, each scoped
to one dimension so no agent needs the whole repository or artifact store
(`artifact-protocol.md` §5):

- `frontend-options-analyst` — only when `bmf_frontend_strategy == user-choice`.
- `workload-mechanism-analyst` — one invocation per distinct workload found in the capability
  map (can fan out further, still `PARALLEL_SAFE`, siblings are independent).
- `database-options-analyst` — always runs; scope narrows by `bmf_database_strategy`.

Example manifest for `workload-mechanism-analyst`:

```yaml
context:
  purpose: "Evaluate scheduling/worker mechanisms for workload in EPIC-012 (Nightly Settlement)"
  required: [ART-CAP-012, ART-EVID-0311, ART-EVID-0312]   # capability + the evidence that named the workload class
  optional: [ART-BOUND-004]                               # boundary record, if a strangler mode was already fixed
  excluded: [everything outside this capability's evidence set]
```

Each analyst returns the structured findings block (`artifact-protocol.md` §4); the primary
`migration-architect` agent (this skill) synthesizes returns into `03-target/options.md` and
Decision Register entries. Never let an analyst write canonical artifacts directly — synthesis
is the single writer (concurrency rule 2, append-oriented bias).

## 2. Frontend

- If `bmf_frontend_strategy != user-choice`, the value **is** the human's prior decision: record
  it as a Decision Register entry with `status: DECIDED`, `decided_option: <value>`, citing the
  config as the evidence source. Do not re-evaluate alternatives.
- If `user-choice` (default): the analyst inventories evidence already produced by `bmf-recon`
  (existing UI technology signals, WebForms/ASPX surface size, any team-skill evidence captured
  during recon) and proposes 2–4 realistic options (e.g. keep server-rendered pages behind the
  strangler boundary vs. Angular/React/Vue/Blazor SPA vs. incremental Razor Pages). Each option
  lists `pros`, `cons`, `constraints`, `evidence` per
  `{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/decision.schema.json`. Compose one
  `DEC-FRONTEND-001` entry, `status: HUMAN_DECISION_REQUIRED`, `blocks` populated once
  `bmf-plan` identifies which epics need the decision (leave `blocks: []` here; `bmf-dependencies`
  fills it when wiring the DAG).

## 3. Worker / scheduler mechanism — candidate-mechanism table

For every workload class discovered in the capability map, list candidate mechanisms with
reasons and constraints. Never collapse this into one recommendation presented as the answer —
the table itself is the deliverable; a `RECOMMENDATION` (labeled as such) may accompany it, but
the Decision Register entry stays `*_DECISION_REQUIRED`, not `DECIDED`.

Workload classes (`DESIGN-BRIEF.md` §11): `SCHEDULED`, `EVENT-DRIVEN`, `QUEUE-DRIVEN`,
`POLLING`, `LONG-RUNNING`, `WORKFLOW`, `STARTUP-SHUTDOWN`, `HOUSEKEEPING`.

Candidate mechanisms and the shape of their reasons/constraints:

| Mechanism | Fits workload classes | Typical reasons | Typical constraints |
| --- | --- | --- | --- |
| Worker Service (`BackgroundService`/`IHostedService`) | STARTUP-SHUTDOWN, LONG-RUNNING, simple SCHEDULED | Minimal footprint; already idiomatic .NET; no new infra | No built-in distributed scheduling, retry, or dashboard; must build idempotency/locking yourself |
| Quartz.NET | SCHEDULED, HOUSEKEEPING | Cron-like scheduling in-process; misfire policies; clustering support | Adds a scheduling framework dependency; clustering needs a shared store (DB) |
| Hangfire | SCHEDULED, QUEUE-DRIVEN, LONG-RUNNING | Dashboard, retries, persistence out of the box; low ceremony | Requires a storage backend (SQL/Redis); dashboard is another surface to secure |
| MassTransit + RabbitMQ | EVENT-DRIVEN, QUEUE-DRIVEN, WORKFLOW (sagas) | Durable pub/sub, saga support, mature .NET ecosystem | New broker to operate; message contract discipline; adds infra to Wave 0 |
| Temporal | WORKFLOW, LONG-RUNNING with compensations | Durable execution, replay, complex multi-step workflows with human-in-the-loop | Heaviest new infra + learning curve; likely overkill below real workflow complexity |
| Kubernetes CronJob | SCHEDULED, HOUSEKEEPING (only if already on k8s) | No app-level scheduler; ops-owned; simple for stateless batch | Requires k8s; weak for sub-minute cadences; no in-process retry semantics |
| Azure-native (Functions Timer / Container Apps Jobs / Logic Apps) | SCHEDULED, EVENT-DRIVEN, POLLING | Managed scaling, pay-per-use, tight Azure integration | Cloud lock-in; cold start for Functions; needs Azure-native target confirmed |

For each workload: cite the evidence that named its class (timer interval, `ServiceBase`
implementation, queue listener, cron expression — from recon/characterize evidence), list 2–4
mechanisms from the table with capability-specific reasons/constraints, and note the
duplicate-execution protection prerequisite (`guardrails.md` §7 — idempotency/job-claim design
is required before any modern implementation shares ownership with the legacy service; that
design itself is not a human decision, it's produced in `references/transitional.md`).

Compose one `DEC-WORKER-<capability-slug>` entry per workload requiring a choice,
`status: ARCHITECTURAL_DECISION_REQUIRED` (a technical tradeoff BMF can recommend on but should
not silently finalize) unless the workload also carries business-semantics implications (e.g.
changing retry/at-least-once vs at-most-once delivery), in which case use
`BUSINESS_DECISION_REQUIRED`.

## 4. Database

- `bmf_database_strategy: preserve` (default) — target architecture keeps the existing engine
  and schema; options here are limited to physical/topology concerns actually evidenced as
  needed (e.g. read-replica for a reporting workload found in recon, connection-pool sizing for
  a newly-parallelized worker). If nothing is evidenced, state that explicitly and skip the
  Decision Register entry — do not invent a need.
- `bmf_database_strategy: modernize` — the analyst proposes evaluated engine/target options
  (never a single choice) citing data-volume, feature-usage (proprietary T-SQL, CLR procs,
  full-text, etc.), and licensing signals gathered during recon/characterize. Compose
  `DEC-DATABASE-001`, `status: HUMAN_DECISION_REQUIRED` (a database engine change is explicitly
  human-owned per `guardrails.md` §3).

## 5. Output

Write `03-target/options.md` (human-readable synthesis of all three dimensions, one section
each, tables as above) and one `decisions/DEC-*.md` file per Decision Register entry, each
conforming to `{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/decision.schema.json`
and registered as artifact type `decision`.
Update `03-target/selected-decisions.md` only for entries already `DECIDED` (e.g. the
pre-decided frontend case) — entries still `*_DECISION_REQUIRED` stay out of that file until
resolved. Return references + the structured findings block; do not inline the tables in the
response once persisted.
