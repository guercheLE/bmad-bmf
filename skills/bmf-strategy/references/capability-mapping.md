# Capability Mapping (STRATEGIZE)

Derives the business capability map from **specialist reports already produced by
`bmf-recon`/`bmf-characterize`** — never the raw repository, never a fresh source scan. This is
the LLM-meaning layer over facts deterministic tools already extracted
(`epistemics.md` §6).

## 1. Inputs (context manifest, `artifact-protocol.md` §5)

```yaml
context:
  purpose: "Derive the capability map for STRATEGY gate"
  required:
    - ART-SYSTEM-001              # bmf-recon synthesized system model
    - ART-RECON-*                 # specialist findings refs (repository/dotnet/webforms/
                                   # windows-service/database/integration/test/config-security)
    - ART-CHAR-*                  # bmf-characterize characterization plan
  optional:
    - ART-EVID-*                  # specific evidence slices pulled on demand while grouping
  excluded:
    - <raw repository files>      # forbidden — capability mapping reasons over reports, not code
```

If a required artifact is missing or unresolved in the registry, stop and report `RECOVERY`
naming the gap — do not approximate from partial inputs.

## 2. Domain grouping

Cluster entry points, services, and DB object groups reported by specialists into business
domains (e.g. Customer, Orders, Billing) using evidence the specialists already cited — routing
tables, controller/page groupings, service boundaries, DB schema clusters, WCF/ASMX contract
groupings. Never invent a domain from a folder or namespace name alone; the grouping must cite
`EVID-...` refs for the entry points and objects it clusters (label the grouping itself
**INFERENCE**, the underlying facts **FACT**).

Domains are disjoint by construction wherever possible; where they are not (shared DB table,
cross-domain call), register an `UNKNOWN-...` rather than forcing an arbitrary split, and record
the observed coupling for the context-map (§6).

## 3. Per-capability derivation

For each candidate capability, populate `capability.schema.json`:

- **id** — allocated centrally (`registry.allocate("CAP")`); never assigned ad hoc.
- **name / domain** — from the grouping in §2.
- **kind** — `business` (default) or `shared-enterprise`. Tag `shared-enterprise` when the
  capability is a cross-cutting concern used by multiple business domains rather than a
  business function in its own right: logging, telemetry/observability, configuration,
  authentication/authorization foundations, error handling, messaging/data-access adapters,
  CI/CD, test harness, strangler routing infrastructure, idempotency/correlation-ID plumbing
  (`DESIGN-BRIEF.md` §2). **Every `shared-enterprise` capability must be flagged
  foundation-first** — it is a Wave 0 candidate; `bmf-plan`/`bmf-schedule` enforce that no
  business-capability epic schedules before its required shared-enterprise enablers complete.
  Do not tag a capability `shared-enterprise` just because it "feels infrastructural" — cite the
  evidence showing multi-domain reuse.
- **entry_points[]** — `{mechanism, location}` per specialist findings, `mechanism` restricted to
  the schema enum (`http`, `webforms-page`, `wcf`, `asmx`, `windows-service`, `scheduled`,
  `queue`, `file-watch`, `other`). A capability may have zero entry points only if it is a
  `shared-enterprise` capability with no direct external trigger (e.g. a shared logging library) —
  document why explicitly.
- **workload_class** — for non-interactive capabilities, classify from the schema enum
  (`interactive`, `scheduled`, `event-driven`, `queue-driven`, `polling`, `long-running`,
  `workflow`, `startup-shutdown`, `housekeeping`) using the windows-service/integration
  specialist findings. This is a **classification**, not a mechanism recommendation — candidate
  execution mechanisms (Worker Service, Quartz.NET, Hangfire, MassTransit+RabbitMQ, Temporal,
  K8s CronJob, Azure-native) are `bmf-architect`'s job, evaluated as options
  (`DESIGN-BRIEF.md` §11), never decided here.
- **database_objects[] / external_integrations[]** — copied from the database/integration
  specialist reports for entry points and services assigned to this capability; do not re-derive
  from SQL text directly.
- **business_criticality** — `critical|high|medium|low`, derived from cited signals (revenue-path
  entry points, transaction-volume markers, criticality notes surfaced by specialists). Label
  **INFERENCE** unless a specialist explicitly recorded criticality as **FACT**.
- **existing_protection** — summarize current test coverage from the test-coverage specialist
  report / characterization plan (e.g. `"Unit + E2E"`, `"Integration only"`, `"None"`).
- **evidence[]** — `EVID-...` refs, `minItems: 1`. A capability with zero evidence is invalid and
  must not be registered.
- **unknowns[]** — `UNKNOWN-...` refs for anything ambiguous about this capability's boundary or
  scope.

Validate every object against `capability.schema.json`
(`{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/capability.schema.json`) before
registering; a schema violation is re-derived, never silently patched by dropping the offending
field.

## 4. Delegation

Per-domain synthesis is `PARALLEL_SAFE` (domains are disjoint by construction, `guardrails.md`
§5): fan out one synthesis subagent per domain, each with a context manifest scoped to that
domain's specialist-finding refs only. A `SEQUENTIAL` reconciliation step follows, resolving
cross-domain overlaps flagged in §2 (shared tables, cross-domain calls) and registering any
resulting `UNKNOWN-...`. Each subagent returns the `artifact-protocol.md` §4 structured block;
the reconciliation step is what actually registers `CAP-...` IDs.

## 5. Registration

Allocate `CAP-...` IDs centrally, write canonical capability artifacts under
`artifacts/planning/`, and produce:

- `02-capabilities/capability-map.md` — human-readable, grouped by domain, one section per
  capability, `shared-enterprise` capabilities called out first per domain group.
- `02-capabilities/capabilities.json` — machine mirror, array of `capability.schema.json`
  objects (kept in sync with the registry, `output-tree.md`).
- `02-capabilities/context-map.md` — domain relationship map from §6.

Update `registry/index.json` atomically (temp file → fsync → rename, `artifact-protocol.md` §6
rule 12).

## 6. Context map

Alongside the capability list, produce a lightweight bounded-context-style map of domain
relationships: which domains share a database object or table (shared kernel), which domain
calls another synchronously/asynchronously (upstream/downstream), and where integration
boundaries sit. This feeds `bmf-dependencies` later — it records direct, observed relationships
only; it does not compute the full DAG (that is the DEPENDENCY phase's job).

## 7. STRATEGY gate

Evaluate against `gate.schema.json`
(`{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/gate.schema.json`), `gate: STRATEGY`.

PASS requires:

- Every discovered entry point from recon is assigned to exactly one capability, or explicitly
  logged as out-of-scope with a cited rationale (no orphan entry points).
- Every capability has `evidence.length >= 1`.
- Every capability with `entry_points.length == 0` is `kind: shared-enterprise` with a documented
  reason.
- Every `shared-enterprise` capability is flagged for foundation-first scheduling.
- Every high-severity unknown raised in §2/§3 has a `resolution.type: spike` recorded
  (`epistemics.md` §4).

`FAIL` blocks the transition to `bmf-architect`; `CONCERNS` requires explicit orchestrator
acknowledgment recorded on the gate artifact (`guardrails.md` §8). Persist the gate under
`gates/`.
