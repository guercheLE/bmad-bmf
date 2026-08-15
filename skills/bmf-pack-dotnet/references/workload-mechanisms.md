# .NET Technology Pack — Workload → Mechanism Options

Per DESIGN-BRIEF §11 and guardrails.md §3: BMF never picks "the" scheduler/worker/messaging
technology for a legacy Windows Service workload. This file supplies **candidate mechanisms per
workload class**, each with fit/constraints, for the calling skill to present as options plus a
Decision Register entry (`decision.schema.json`) — never as a single answer.

Workload classes come from `detection.md` §4's signals, classified by `bmf-recon`'s
windows-service analyst as one or more of: `SCHEDULED / EVENT-DRIVEN / QUEUE-DRIVEN / POLLING /
LONG-RUNNING / WORKFLOW / STARTUP-SHUTDOWN / HOUSEKEEPING`. A service can carry more than one
label — evaluate mechanisms per label, then let `bmf-architect` reconcile into one Decision
Register entry per service if a single mechanism must host all its labels.

## Candidate mechanisms by workload class

| Workload class | Candidate mechanism | Fit | Constraints |
| --- | --- | --- | --- |
| **SCHEDULED** | Worker Service + `IHostedService` timer (`PeriodicTimer`) | Simplest; no new infra | No built-in distributed-lock/misfire handling — must add one (guardrails.md §7 prerequisite) |
| **SCHEDULED** | Quartz.NET | Rich cron/calendar semantics, clustering support, in-process | Adds a scheduling framework dependency; persistence store (ADO.NET/JobStore) needed for clustering |
| **SCHEDULED** | Hangfire | Built-in dashboard, recurring/delayed jobs, retry policy out of the box | Requires a storage backend (SQL Server/Redis); dashboard is another surface to secure |
| **SCHEDULED** | K8s CronJob | Infra-native, no in-process scheduler code, trivially horizontally isolated | Requires Kubernetes; cold-start latency per run; misfire/catch-up semantics are the platform's, not the app's |
| **SCHEDULED** | Azure Functions (Timer trigger) | Serverless, no host to operate | Vendor lock-in; execution time limits; cold start on consumption plan |
| **EVENT-DRIVEN** | MassTransit + RabbitMQ | Mature .NET messaging abstraction, saga/state-machine support, retry/outbox patterns built in | Requires a broker; consumer idempotency still the app's responsibility |
| **EVENT-DRIVEN** | Azure Service Bus (native SDK or MassTransit transport) | Managed broker, sessions/dedup built in | Vendor lock-in; cost at high throughput |
| **EVENT-DRIVEN** | Temporal | Durable execution, built-in retries/timers/history, strong for long-running event chains | Heavier operational footprint (separate service); steeper learning curve |
| **QUEUE-DRIVEN** | MassTransit + RabbitMQ | Same as EVENT-DRIVEN row — most legacy MSMQ/queue-listener workloads map cleanly here | Migrating MSMQ semantics (transactional queues) needs explicit mapping, not assumed equivalence |
| **QUEUE-DRIVEN** | Azure Service Bus / Storage Queues + WebJobs/Functions | Managed, low ops | Vendor lock-in; message size/throughput limits differ from MSMQ |
| **POLLING** | Worker Service with backoff (`PeriodicTimer` + jitter) | Direct 1:1 port of the existing loop shape | Polling is often a workaround for missing eventing — flag as a candidate to redesign toward EVENT-DRIVEN, but that redesign is out of scope for a mechanical port |
| **POLLING** | Convert to EVENT-DRIVEN (MassTransit/Service Bus) if the polled source can emit events | Removes polling latency/cost entirely | This is an architectural change, not a strangler port — always a Decision Register candidate, never assumed |
| **LONG-RUNNING** | Worker Service (`BackgroundService.ExecuteAsync` loop) | Direct host-shell replacement (`migration-map.md` replace-host row) | Needs graceful shutdown handling (`CancellationToken`) the legacy `OnStop` may not have had |
| **LONG-RUNNING** | Temporal / Durable Functions | Survives process restarts mid-workflow, built-in compensation | Overkill if the work is stateless per run; justified when state must survive crashes |
| **WORKFLOW** | Temporal | Purpose-built: durable state machines, versioned workflows, compensation | New paradigm for the team — steepest learning curve of any option here |
| **WORKFLOW** | Durable Functions (Azure) | Similar durable-orchestration model, serverless | Vendor lock-in; orchestrator-function constraints (deterministic replay) |
| **WORKFLOW** | MassTransit sagas | Stays within the messaging stack if one is already chosen for EVENT/QUEUE workloads | Saga complexity grows fast; less suited to long human-timescale workflows than Temporal |
| **STARTUP-SHUTDOWN** | Worker Service `IHostedService.StartAsync`/`StopAsync`, or app-host `IHostApplicationLifetime` hooks | Direct equivalent to `OnStart`/`OnStop`, no new mechanism needed | None significant — this class rarely needs a Decision Register entry unless bundled with another label |
| **HOUSEKEEPING** | K8s CronJob | Isolated, doesn't compete with app-host resources, easy to observe pass/fail per run | Requires Kubernetes |
| **HOUSEKEEPING** | Hangfire recurring job | Keeps housekeeping visible on the same dashboard as other scheduled jobs | Same storage-backend constraint as the SCHEDULED row |
| **HOUSEKEEPING** | Azure Functions (Timer trigger) | Serverless, cheap for infrequent low-volume cleanup | Execution time limits may not fit large archive/purge jobs |

## Decision Register handoff

When a workload's candidate list carries real tradeoffs (differing infra dependencies, cost
model, or operational maturity — which is essentially every row above), `bmf-architect` drafts a
`DEC-xxx` entry:

- `question`: e.g. "Mechanism for `PaymentReconciliationService` (SCHEDULED + HOUSEKEEPING)?"
- `status`: `ARCHITECTURAL_DECISION_REQUIRED` (team-level infra choice) or
  `HUMAN_DECISION_REQUIRED` (cost/vendor-lock-in has business impact)
- `options`: the candidate rows above that apply, each with `pros`/`cons`/`constraints`/`evidence`
  (evidence = the `EVID-*` refs from `detection.md` §4 that produced the workload
  classification)
- `blocks`: the epic/story implementing that service's strangling — the DAG blocks on this
  decision (epistemics.md §4: a high-impact Unknown/Decision blocks its dependents)

Never collapse this into a single recommended mechanism presented as settled — `recommendation`
is allowed (a reasoned lean), `decided_option` is not, until a human or the architecture owner
sets it.
