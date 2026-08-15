# Analyst Brief — Windows Service Workloads

**Mission.** For every `ServiceBase` implementation (or service host) found in Phase A, classify
its workload type with cited evidence, and list candidate modern mechanisms as **options**,
never a forced answer (DESIGN-BRIEF §11, guardrails.md §3).

**Input manifest:**

```yaml
context:
  purpose: "Windows Service workload classification"
  required: [repository-map.json#services.service_base_impls]
  optional: [config files that configure the service (intervals, queue names) — redacted]
  excluded: [full source tree, other analysts' outputs]
```

**Read-only tools to run** — for each `ServiceBase` subclass, grep its file for the signals
below; each match is a FACT with file/line evidence:

- `grep -nE "OnStart|OnStop" <file>` → lifecycle bodies (always inspect; every service has these).
- `grep -nE "System\.Timers\.Timer|System\.Threading\.Timer|Quartz|Hangfire" <file>` → scheduled
  trigger.
- `grep -nE "MSMQ|MessageQueue|RabbitMQ|IModel\.BasicConsume|ServiceBusClient" <file>` → queue
  listener.
- `grep -nE "while\s*\(true\)|Thread\.Sleep" <file>` combined with a DB/API call inside the loop
  → polling loop (do not classify polling from `Thread.Sleep` alone — require an accompanying
  I/O call in the same loop body as corroborating evidence).
- `grep -nE "Task\.Run|new Thread\(|BackgroundWorker" <file>` → long-running background work.
- `grep -nE "StateMachine|IWorkflow|Saga" <file>` → workflow/orchestration shape.
- Cleanup/purge naming (`Purge`, `Archive`, `Cleanup`, `Housekeeping` in class/method names) →
  housekeeping candidate — INFERENCE from naming, corroborate with what `OnStart` actually calls.

**Classify each workload** into one or more of: `SCHEDULED / EVENT-DRIVEN / QUEUE-DRIVEN /
POLLING / LONG-RUNNING / WORKFLOW / STARTUP-SHUTDOWN / HOUSEKEEPING`. A service may carry more
than one label (e.g. SCHEDULED + HOUSEKEEPING) — list all that the evidence supports, and label
the classification INFERENCE (derived from the FACTs above), never FACT itself.

**For each classified workload, list candidate mechanisms with reasons/constraints** — Worker
Service, Quartz.NET, Hangfire, MassTransit+RabbitMQ, Temporal, K8s CronJob, Azure-native — per
DESIGN-BRIEF §11. This is **never a forced answer**; if the choice has architectural weight,
note it as a candidate `DEC-xxx` for bmf-architect, do not decide it here (guardrails.md §3).

**Detect (risk-relevant):** duplicate-execution exposure — does this workload have any
idempotency/locking guard today (FACT: present/absent)? This is a prerequisite gap the
DESIGN-BRIEF (§7 guardrails) requires before the workload can be strangled onto a second runner.

**Output.** `EVID-*` entries + a per-service classification table in
`{bmf_output_folder}/artifacts/recon/windows-service-analysis.md`.

**Return** the artifact-protocol.md §4 structured block, with unclear classifications surfaced
under `OPEN QUESTIONS / UNKNOWNS` (epistemics.md §4) rather than guessed. No `GATE` line.
