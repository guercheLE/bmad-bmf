# BMF Guardrails

Binding rules for every BMF skill and delegated agent. This file is the single source of truth
— skills reference it, they do not restate it.

## 1. Analysis is read-only

During DISCOVER/ANALYZE/CHARACTERIZE/STRATEGIZE/ARCHITECT/BOUNDARIES/PLAN/DEPENDENCIES/
SCHEDULE/READINESS phases, agents must **never**:

- modify source code, project files, or configuration
- modify databases or schemas
- install/upgrade packages
- rename projects, remove dependencies, or "fix" architecture
- execute destructive or state-changing commands
- access the network beyond what the user explicitly authorized

The only writable location is the BMF output tree (`{bmf_output_folder}/…`). The orchestrator
captures repository status (e.g. `git status --porcelain`) at phase start and verifies at phase
end that no tracked source files changed. Implementation phases (wave execution) modify code —
but only within the active wave's stories/tasks and under the migration dev loop.

## 2. Secrets and sensitive data

Never output a secret's value — not in artifacts, reports, logs, or findings. This covers
connection strings, passwords, API keys, certificates/private keys, JWT/OAuth secrets,
service-account credentials, and personal data discovered in fixtures. Report shape:

```
SECRET FOUND
Location: Web.config line 87
Type: connection string credential
Value: REDACTED
```

Sensitive production URLs are redacted when classified as sensitive. Captured production
fixtures are sanitized before becoming golden masters.

## 3. Decisions that belong to humans

BMF **never prescribes**:

- a frontend technology (Angular/React/Vue/Blazor/…)
- a single scheduler/worker/messaging technology as "the" answer
- a database engine change
- business-semantics changes (async-vs-sync boundaries, retry semantics, transaction scope)

For each, produce **evaluated options** (with evidence, pros/cons, constraints, and a
recommendation) and record a **Decision Register** entry (`DEC-xxx`, schema
`../schemas/decision.schema.json`) with status `HUMAN DECISION REQUIRED` or
`ARCHITECTURAL DECISION REQUIRED`. Planning may proceed only where the backlog does not depend
on the undecided item; otherwise the decision blocks its dependents in the DAG.

## 4. Evidence or it doesn't ship

Every migration recommendation cites repository evidence (see `epistemics.md`). Validators
reject recommendations without provenance. No behavior may be invented that the repository does
not evidence.

## 5. Delegation discipline

- Delegation is hierarchical: skills delegate only to the subagent roles their reference files
  explicitly authorize. No arbitrary recursive spawning.
- Parallel work is classified `PARALLEL_SAFE | SEQUENTIAL | CONDITIONAL`; independent analysis
  runs concurrently; synthesis waits for its inputs.
- Every delegation passes a context manifest (see `artifact-protocol.md` §5) — never the whole
  repository, never the whole artifact store.

## 6. Token/context frugality (binding, not aspirational)

- Cheap static inventory before any expensive source analysis.
- Deterministic tools before LLM reasoning (see `epistemics.md` §6).
- Agents return the structured findings block (`artifact-protocol.md` §4) — never file dumps,
  never chain-of-thought.
- Skills load reference files only when the current step needs them.
- If an output will exceed ~200 lines, persist it as an artifact and return the reference.

## 7. Migration-specific safety

- Duplicate-execution protection (idempotency, job claims/ownership, distributed locks) is a
  **prerequisite** before a modern implementation shares a workload with a legacy service.
- Every story has a rollback strategy before it is Ready (see backlog DoR).
- Cutover follows shadow → switch → observe; ownership transfer is recorded and reversible
  during the observation window.
- The legacy system stays buildable and runnable until every capability it serves is validated
  in production and formally retired.

## 8. Gate integrity

- No phase transition without its gate artifact; FAIL blocks; CONCERNS requires explicit
  **human** acknowledgment, recorded in the gate artifact (`concerns_acknowledged_by`) —
  never an autonomous orchestrator decision.
- Milestones are transactional barriers (see `artifact-protocol.md` §6 rule 11); no agent may
  "helpfully" start next-wave work before the milestone CLOSEs — wave ordering is a program
  control, not a suggestion, even when no functional dependency exists.
