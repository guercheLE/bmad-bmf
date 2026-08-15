# .NET Technology Pack — Workload → Mechanism Options

Per DESIGN-BRIEF §11 and guardrails.md §3: BMF never picks "the" scheduler/worker/messaging
technology for a legacy Windows Service workload. This file supplies a deterministic
classification procedure, then **candidate mechanisms per target category**, each with
fit/durability/retry/ops/cost/constraints, for the calling skill to present as options plus a
Decision Register entry (`decision.schema.json`) — never as a single answer.

## 1. Classification procedure

`bmf-recon`'s windows-service analyst classifies each service from `detection.md` §4's grep
signals — never from naming or "looking around". A service can carry more than one raw label.

| Detected signal (detection.md §4) | Implies raw class | Confidence |
| --- | --- | --- |
| Timer-driven trigger (`Timers.Timer`/`Threading.Timer`/Quartz/Hangfire reference) | SCHEDULED | high |
| Queue listener (MSMQ/`MessageQueue`/RabbitMQ/`ServiceBusClient`) | QUEUE-DRIVEN | high |
| Polling loop (`while(true)`/`Thread.Sleep` + I/O call in body) | POLLING — provisional, see disguised-queue tell below | medium |
| Long-running background work (`Task.Run`/`new Thread`/`BackgroundWorker`) | LONG-RUNNING — provisional, see disguised-workflow tell below | medium |
| Workflow/orchestration naming (`StateMachine`/`IWorkflow`/`Saga`) | WORKFLOW — provisional, naming alone is not sufficient | low |
| Housekeeping naming (`Purge`/`Archive`/`Cleanup`) | HOUSEKEEPING | low |
| Only `OnStart`/`OnStop`, no other signal in the class body | STARTUP-SHUTDOWN | high |
| No timer/queue/loop signal, but an external caller (HTTP/RPC/library entry point) invokes the method | EVENT-DRIVEN | medium |

### Disguised-queue and disguised-workflow tells

Two shapes are consistently misclassified from surface appearance alone. Both require the
corroborating grep below before the label is locked — this is the deterministic test, not an
LLM impression:

| Looks like | Deterministic tell | Reclassify as |
| --- | --- | --- |
| POLLING (DB poll loop) | Loop body both selects rows filtered by a status column (`WHERE ... Status = 'Pending'`) **and** issues `UPDATE ... SET Status =` on the same table around the processing call | QUEUE-DRIVEN (disguised) — the status column is a hand-rolled queue; claim/lock semantics apply, see §5 |
| POLLING (DB poll loop) | Selects rows with no status-column claim/update in the loop | POLLING (genuine) — stays POLLING |
| LONG-RUNNING (`Task.Run`/thread) | Persists a `CurrentState`/`Status` column, re-reads it at method/loop entry, and a `switch`/`if` chain over that value spans more than one method or more than two states | WORKFLOW (disguised) — state must survive a process restart mid-transition, not just a long in-memory run |
| LONG-RUNNING (`Task.Run`/thread) | All state is local to one invocation; nothing persisted between runs | LONG-RUNNING (genuine, stateless-per-run) |

Both tells produce `source-reference` evidence at confidence **medium**; the calling skill
corroborates manually before finalizing the classification (epistemics.md §1) — `Saga`/`Workflow`
naming alone never settles it, and neither does `Thread.Sleep` alone (detection.md §4).

## 2. Raw class → target category

Mechanism selection happens per **target category**, not per raw label — several raw labels
collapse onto the same execution shape:

| Raw class(es) | Target category | Why |
| --- | --- | --- |
| SCHEDULED, HOUSEKEEPING | **Scheduled command** | Bounded unit of work, calendar/cron-triggered, no external event to wait on |
| POLLING (genuine), LONG-RUNNING (genuine, stateless-per-run) | **Background command** | Runs continuously or on a short interval; not calendar-bound, not a broker consumer |
| EVENT-DRIVEN, QUEUE-DRIVEN, POLLING (disguised queue) | **Event processing** | Triggered by an external message/event; consumer-shaped, claim/ack semantics apply |
| LONG-RUNNING (disguised workflow), WORKFLOW (genuine) | **Long-running workflow** | Must survive process restart mid-execution; durable state machine, not a single run |
| STARTUP-SHUTDOWN | *(no category — direct port)* | Maps 1:1 to `IHostedService.StartAsync`/`StopAsync`; no mechanism choice, no Decision Register entry unless bundled with another label |

A service carrying multiple labels gets evaluated per label; `bmf-architect` reconciles into one
Decision Register entry per service only if a single mechanism must host all of them.

## 3. Candidate mechanisms by target category

Columns: **Fit** (why it matches the category) · **Durability** (does job/consumer state survive
a process crash or restart) · **Retry** (built-in or hand-rolled) · **Ops** (how failures/history
are observed) · **Cost** (licensing/infra) · **Constraints**.

### Scheduled command

| Mechanism | Fit | Durability | Retry | Ops | Cost | Constraints |
| --- | --- | --- | --- | --- | --- | --- |
| Worker Service + `IHostedService`/`PeriodicTimer` | Simplest, no new infra | None — in-memory schedule, missed runs during downtime are lost unless hand-built | Hand-rolled | Only what you log | Free; `PeriodicTimer` requires .NET 6+ (verify target TFM) | No distributed lock/misfire handling — must add one (§5 prerequisite) |
| Quartz.NET | Rich cron/calendar semantics, clustering | Durable only with ADO.NET `JobStore` configured (RAMJobStore is not) | Configurable misfire policy (ignore/fire-now/do-nothing), not automatic backoff | No built-in UI; needs a plugin | Apache 2.0, free; persistent store needs a DB | Clustering requires the shared JobStore, not RAMJobStore |
| Hangfire | Built-in dashboard, recurring/delayed jobs | Durable by design (SQL Server/Redis-backed) | Built-in `[AutomaticRetry]`, exponential backoff | Dashboard UI ships in the box | Core LGPLv3 free; Pro is commercial; needs SQL/Redis storage | Dashboard is another surface to secure |
| K8s CronJob | Infra-native, no in-process code, isolated per run | Durable at infra level (Job object, `kubectl` history) | `backoffLimit` on the Job — pod-restart retry, not app-level | `kubectl get cronjob/jobs/pods` | No license cost; requires an operated Kubernetes cluster | Cold start per run; misfire/catch-up is the platform's, not the app's |
| Azure Functions (Timer trigger) | Serverless, no host to operate | Managed schedule; execution state not durable (use Durable Functions for that) | Platform retry policy (fixed/exponential), coverage varies by binding — verify per binding | Portal + Application Insights | Consumption pay-per-execution or Premium plan; vendor lock-in | Execution time limits; cold start on consumption plan |

### Background command

| Mechanism | Fit | Durability | Retry | Ops | Cost | Constraints |
| --- | --- | --- | --- | --- | --- | --- |
| Worker Service `BackgroundService.ExecuteAsync` loop, backoff + jitter | Direct 1:1 port of a genuine polling/long-run loop | None — restart resumes from scratch | Hand-rolled | Only what you log | Free, no new infra | Needs graceful shutdown (`CancellationToken`) the legacy `OnStop` may not have had |
| Hangfire (fire-and-forget jobs, continuations) | Reuses the same dashboard/storage as scheduled jobs if already chosen | Durable (SQL/Redis-backed) | Built-in retry/backoff | Dashboard UI | Same storage-backend cost as above | Continuation chains can grow hard to trace without discipline |
| Azure WebJobs (continuous) | Runs alongside an existing App Service, low new-infra cost | Not durable by itself | Hand-rolled | Portal + Application Insights | App Service plan cost; "Always On" required for continuous mode | Tied to the App Service lifecycle; scaling is the plan's, not the job's |

### Event processing

| Mechanism | Fit | Durability | Retry | Ops | Cost | Constraints |
| --- | --- | --- | --- | --- | --- | --- |
| MassTransit + RabbitMQ | Mature .NET messaging abstraction, outbox support | Durable if queues/exchanges/messages declared durable | Built-in retry middleware (`UseMessageRetry`), configurable policy | No built-in UI; pair with RabbitMQ management UI | Apache 2.0 free; broker self-hosted or managed (cost varies) | Consumer idempotency is still the app's responsibility (§5) |
| NServiceBus | Mature saga/retry/outbox model, strong enterprise tooling | Durable via transport-level persistence | Built-in first-level (immediate) + second-level (delayed) retries | ServicePulse/ServiceInsight (separate tooling) | **Licensing note**: commercial; free tier capped by endpoint/throughput — current thresholds change, verify Particular Software's pricing page before costing (spike) | Broker/transport choice constrains the licensing tier |
| Azure Service Bus (native SDK or MassTransit transport) | Managed broker, sessions/dedup built in | Durable, at-least-once, dead-letter queue | Max-delivery-count → DLQ; app-driven redelivery otherwise | Portal metrics, DLQ inspection | Azure consumption/tier cost | Vendor lock-in; message size/throughput limits differ from MSMQ — map explicitly, don't assume equivalence |
| Azure Functions (Service Bus/Queue trigger) | Serverless consumer, no host to operate | Durable (Service Bus itself) | Platform-managed redelivery via trigger SDK | Portal + Application Insights | Consumption/Premium plan cost; vendor lock-in | Execution time limits per invocation |

### Long-running workflow

| Mechanism | Fit | Durability | Retry | Ops | Cost | Constraints |
| --- | --- | --- | --- | --- | --- | --- |
| Temporal | Purpose-built durable execution; full history persisted | Durable by design — survives worker crash, resumes exactly where left off | Configurable retry policy per activity, built into the execution model | Temporal Web UI ships in the box, full per-run history | Open-source self-hosted (operate Temporal Server + DB) or paid Temporal Cloud | Steepest learning curve here; meaningful operational footprint either way |
| Azure Durable Functions | Similar durable-orchestration model, serverless | Durable via Azure Storage Task Hub | Configurable retry policy per activity function | Portal + Durable Functions status-query API | Same billing as Azure Functions + Task Hub storage | Orchestrator function must be deterministic (no direct I/O/`DateTime.Now`/random — use context APIs) |
| MassTransit sagas | Stays in the messaging stack if one is already chosen for event processing | Durable via saga repository/state persistence | Inherits MassTransit retry middleware | Same as MassTransit above — no dedicated saga UI | Same as MassTransit above | Saga complexity grows fast; weaker fit than Temporal for long human-timescale workflows |

## 4. Scheduler-triggers-use-case rule

DESIGN-BRIEF §2.5: hosts trigger use cases, they never contain them. Whatever mechanism wins the
Decision Register entry, the timer callback / consumer handler / orchestrator activity stays a
**thin adapter**: resolve the use case, pass in the trigger payload (or nothing, for pure
cron), invoke it, translate the result to the mechanism's success/failure/ack contract. Business
logic, data access, and cross-capability calls live in the invoked slice, not in the
`Execute`/`Consume`/`Handle` method. This is what makes the mechanism swappable later without
touching behavior — the same test used for HTTP hosts (`migration-map.md`) applies here.

## 5. Duplicate-execution safety prerequisites

DESIGN-BRIEF §3: duplicate-execution protection is a prerequisite for service strangling, not an
afterthought. Required primitive per mechanism family:

| Mechanism family | Duplicate-execution risk source | Required primitive |
| --- | --- | --- |
| Worker Service / Quartz (non-clustered) | Two host instances both fire the same schedule | Distributed lock (`sp_getapplock`, Redis lock, or Quartz clustered JobStore) |
| Hangfire | Retry after partial failure re-runs a job that partially succeeded | Idempotency key on the business operation + Hangfire's built-in distributed lock |
| MassTransit/NServiceBus/Service Bus consumers | At-least-once delivery redelivers on ack timeout/crash | Consumer-side idempotency key (message id or business key) + outbox if the consumer also publishes |
| Disguised-queue (DB status-column claim) | Two pollers both select the same "pending" row | Explicit row claim (`UPDATE ... SET Status='Claimed' WHERE Status='Pending' AND Id=@id` with rowcount check, or `sp_getapplock`) before processing |
| Temporal/Durable Functions | Workflow replay re-executes non-idempotent activity code | Activities must be idempotent or use deterministic-replay-safe APIs (context, not raw I/O) |

Gate — all of the following must hold **before** any modern worker is allowed to run
concurrently with the legacy service on the same workload (dual-run, shadow mode, or cutover
window):

- [ ] A business-level idempotency key is defined for the operation (order id + operation type,
  not a transport-level message GUID)
- [ ] Ownership is exclusive per unit of work — legacy XOR modern claims a given job/message/row,
  never both, for any given execution attempt
- [ ] The claim/lock primitive from the table above is implemented and covered by a test that
  simulates concurrent claimants
- [ ] Outbox pattern is in place if the workload both consumes input and publishes/writes side
  effects (prevents dual-write inconsistency)
- [ ] A differential or shadow-mode test (testing-recipes.md) proves a duplicated delivery/run
  produces no duplicate business-level side effect
- [ ] A rollback path is defined: which side re-claims ownership if cutover fails mid-flight

This checklist is part of the capability's Definition of Ready for SWITCH (DESIGN-BRIEF §6); an
unchecked item blocks the SWITCH stage, not just a warning.

## 6. Decision Register handoff

When a target category's candidate list carries real tradeoffs (differing infra dependencies,
cost model, licensing, or operational maturity — effectively every row above), `bmf-architect`
drafts a `DEC-xxx` entry (`decision.schema.json`):

- `question`: e.g. "Mechanism for `PaymentReconciliationService` (Scheduled command +
  Housekeeping)?"
- `status`: `ARCHITECTURAL_DECISION_REQUIRED` (team-level infra choice) or
  `HUMAN_DECISION_REQUIRED`/`BUSINESS_DECISION_REQUIRED` (cost or vendor lock-in has business
  impact — e.g. NServiceBus licensing, Temporal Cloud vs self-hosted)
- `options`: the candidate rows that apply, each with `pros`/`cons`/`constraints`/`evidence`
  (evidence = the `EVID-*` refs from detection.md §4 that produced the classification)
- `blocks`: the epic/story implementing that service's strangling — the DAG blocks on this
  decision until resolved (epistemics.md §4)

`recommendation` (a reasoned lean) is allowed; `decided_option` is not, until a human or the
architecture owner sets it. Never collapse this into a single mechanism presented as settled.
