# Migration Boundaries / Migration Slices (BOUNDARIES)

Constructs one **Migration Boundary** (Migration Slice) per capability, conforming to
`boundary.schema.json`, once `bmf-architect` has produced target architecture. This step selects
**strangler mode** and **migration mode** per capability; mode mechanics, duplicate-execution
protections, and the shadow-mode option are detailed in `./strangler.md` — load it before §3
below.

## 1. Precondition

`ARCHITECTURE` gate exists with `status: PASS` or acknowledged `CONCERNS`, and
`03-target/architecture.md` + `02-capabilities/capabilities.json` resolve in the registry. A
boundary may still reference an **undecided** target host (`DEC-...` placeholder, §2) — that is
normal, not a blocker. What blocks is the ARCHITECTURE gate itself being absent.

## 2. Inputs (context manifest, per capability)

```yaml
context:
  purpose: "Construct the Migration Boundary for CAP-0xx"
  required:
    - ART-CAP-0xx                 # the capability being bounded
    - ART-ARCH-*                  # bmf-architect target/transitional architecture decisions
    - DEC-...                     # any Decision Register entries touching this capability's host
  optional:
    - ART-BND-*                   # sibling boundaries, for direct dependency-edge detection only
  excluded:
    - <raw repository files>
    - <the full capability set beyond this capability and its declared coupling>
```

One capability's boundary construction never reads another capability's full detail — only the
coupling already recorded in `02-capabilities/context-map.md`.

## 3. Per-capability construction

### `legacy` block
Copy directly from the capability's own `entry_points`, and the database/integration fields
already on `CAP-0xx` — no new repository reads.

### `target` block
- `architecture` — the pattern selected by `bmf-architect` (e.g. `vertical-slice`).
- `host` — the selected or candidate host (e.g. `aspnet-core`, `worker`), or a `DEC-...`
  reference when the host is not yet human-decided. **Never guess a host**
  (`guardrails.md` §3).
- `feature` — target feature path/name, `Domain/Feature` convention (e.g. `Customer/Register`).

### `strategy` block

1. **`pattern`** (`strangler | extract-and-port | rewrite | retire`):
   - `strangler` — default whenever the capability has live callers/users to migrate
     incrementally.
   - `extract-and-port` — small, isolated, low-risk utility with no incremental-cutover value
     (no live external callers to route around).
   - `rewrite` — rare; the capability's shape fundamentally changes in the target (cite the
     architecture decision that forces this).
   - `retire` — capability confirmed dead or duplicate; cite the evidence.
2. **`strangler_mode`** (`routing | scheduling-ownership | capability | none`) — `none` only for
   `pattern: retire`. See `./strangler.md` §1 for the selection heuristic driven by
   `workload_class` + `entry_points` mix. Document the choice as **INFERENCE** citing the
   capability fields it rests on.
3. **`migration_mode`** (`shadow-then-switch | direct-switch | parallel-run`):
   - `shadow-then-switch` — default for `business_criticality: critical|high`, or any capability
     sharing a workload with legacy (`guardrails.md` §7). See `./strangler.md` §3.
   - `direct-switch` — low risk, low criticality, cleanly reversible.
   - `parallel-run` — rare; only when the business tolerates dual writes with reconciliation
     (e.g. append-only logs). Document the reconciliation approach in `prerequisites`.
   - A `critical`/`high` capability choosing anything lighter than `shadow-then-switch` requires
     an explicit documented rationale — the BOUNDARY gate checks for it (§6).

### `testing` block
Driven by `business_criticality` × `existing_protection` (both already on the capability):

| business_criticality | existing_protection | characterization | differential |
| --- | --- | --- | --- |
| critical/high | None/Integration only | required | required |
| critical/high | Unit + E2E | required | recommended |
| medium/low | any | recommended | recommended |

`contract` is `required` whenever the capability has `external_integrations`, else
`not-applicable`. `testcontainers[]` is derived from `database_objects`/`external_integrations`
mapped to infra kind (`sqlserver`, `rabbitmq`, `redis`, `azurite`, `wiremock`, `smtp`) — never
substitute EF InMemory/SQLite for behavior-critical DB work (`DESIGN-BRIEF.md` §3).

### `risk` block — algorithmic scoring (`epistemics.md` §5)

```
score = 0.25·criticality + 0.15·dependency_count_norm + 0.15·integration_count_norm
      + 0.20·database_coupling_norm + 0.15·test_gap + 0.10·concurrency_complexity
```

Each factor normalized to `[0,1]` before weighting:

- `criticality`: critical=1.0, high=0.7, medium=0.4, low=0.15.
- `dependency_count_norm` / `integration_count_norm`: `count / max(count across all boundaries in
  this run, 1)`, capped at 1.0.
- `database_coupling_norm`: 1.0 if `database_objects` includes tables shared with ≥2 other
  capabilities (per context-map), else `len(database_objects) / 10` capped at 1.0.
- `test_gap`: existing_protection None=1.0, Integration only=0.6, Unit only=0.4, Unit+E2E=0.1.
- `concurrency_complexity`: 1.0 for `queue-driven`/`workflow`/`scheduled` workload_class sharing
  a workload with legacy, 0.5 for other non-interactive, 0.1 for `interactive`.
- `legacy_coupling` folds into `dependency_count_norm` above (dependencies already capture it);
  do not double-count.

`level`: `score >= 0.7 → critical`, `>= 0.5 → high`, `>= 0.3 → medium`, else `low`. Record the raw
factor values in `risk.factors` for auditability. The LLM may adjust the computed `score` only
with cited evidence and an explicit note in the boundary artifact — never silently override it
(`epistemics.md` §5).

### `prerequisites[]`
List, as item IDs or short strings:
- **Migration adapter / anti-corruption rules** — translation between legacy and modern
  data/contract shapes needed during coexistence. **Always mark these temporary** — cross-
  reference the capability's future Retirement Plan item (`DESIGN-BRIEF.md` §6); they own no
  permanent place in the target architecture.
- **Duplicate-execution protection** — idempotency keys, job claim/ownership, distributed locks.
  **Mandatory prerequisite** before a modern implementation shares a workload with legacy
  (`guardrails.md` §7) — required whenever `strangler_mode: scheduling-ownership` or `capability`
  with a non-interactive entry point. See `./strangler.md` §2.

### `dependencies[]`
Other `CAP-.../BND-...` IDs this boundary depends on — direct edges only (shared DB tables,
upstream data producers) observed from the context-map. Full DAG validation is `bmf-dependencies`'
job; do not attempt cycle detection or transitive closure here.

### `evidence[]`
`EVID-...` refs supporting the boundary's classification choices.

Validate every object against `boundary.schema.json`
(`{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/boundary.schema.json`) before
registering.

## 4. Decision Register discipline

Whenever `target.host`, a database target, or any business-semantics choice (async-vs-sync,
retry semantics, transaction scope) is not yet human-decided, **do not guess**. File a `DEC-...`
entry (`decision.schema.json`) with `status: HUMAN_DECISION_REQUIRED` or
`ARCHITECTURAL_DECISION_REQUIRED`, reference it from the boundary, and add the boundary's
dependents to `DEC-....blocks`. `bmf-plan` is what turns a blocking decision into a blocked
backlog item — this step only records the reference.

## 5. Registration

Allocate `BND-...` IDs centrally, write canonical boundary artifacts under
`artifacts/planning/`, and produce:

- `04-migration/boundaries.json` — machine mirror, array of `boundary.schema.json` objects.
- `04-migration/dependency-graph.json` — seed of direct edges only (§3 `dependencies[]` across
  all boundaries); `bmf-dependencies` builds and validates the full DAG from this seed.
- `04-migration/risks.md` — rollup of every boundary's `risk` block, sorted descending by score.
- `04-migration/assumptions.md` — mirrors `UNKNOWN-.../ASSUME-...` entries touched during
  boundary construction.
- `04-migration/rollback-strategy.md` — per boundary: legacy-path re-enable mechanism
  (router revert / feature flag / ownership claim release), data-reconciliation notes. Required
  before any of the capability's stories can reach Definition of Ready (`DESIGN-BRIEF.md` §6).

Update `registry/index.json` atomically.

## 6. BOUNDARY gate

Evaluate against `gate.schema.json`, `gate: BOUNDARY`. PASS requires:

- Every capability from `02-capabilities/capabilities.json` has exactly one boundary (or an
  explicit, evidenced `pattern: retire` boundary).
- Every boundary has `strategy.pattern` and `strategy.strangler_mode` set (`none` only paired
  with `retire`).
- Every `critical`/`high` `business_criticality` boundary has `migration_mode:
  shadow-then-switch`, or an explicit documented rationale for a lighter mode.
- Every boundary sharing a workload with legacy lists duplicate-execution prerequisites.
- Every `risk.score` is present and computed via §3's formula, not free-text.
- No boundary references an undecided `DEC-...` for `target.host` that is missing from the
  Decision Register.

`FAIL` blocks the transition to `bmf-plan`; `CONCERNS` requires explicit orchestrator
acknowledgment recorded on the gate artifact (`guardrails.md` §8). Persist the gate under
`gates/`.
