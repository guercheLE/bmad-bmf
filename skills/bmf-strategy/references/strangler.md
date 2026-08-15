# Strangler Modes, Duplicate-Execution Danger, Shadow Mode

Loaded by `./boundaries.md` §3 when selecting `strategy.strangler_mode` and
`strategy.migration_mode`. Three strangler modes exist (`DESIGN-BRIEF.md` §2):
**routing** (web), **scheduling-ownership** (services), and **capability** (primary, an umbrella
of the other two).

## 1. The three modes

### Routing (web)
For capabilities whose entry points are primarily HTTP/web (`mechanism: http | webforms-page`).
A routing layer — reverse proxy, API gateway, or in-app router — inspects each incoming request
and dispatches it to legacy or modern based on route/path/feature flag/percentage. As the modern
implementation proves itself, routing weight shifts from legacy to modern until legacy is fully
bypassed for that route.

```
client ──▶ router ──▶ legacy   (unmigrated routes / rollback)
                  └──▶ modern  (migrated routes, weight increases over time)
```

Only one implementation ever serves a given request — no duplicate-execution risk by
construction. Risk lives in behavioral divergence between the two paths, which characterization/
differential testing (`DESIGN-BRIEF.md` §3) exists to catch before weight shifts.

### Scheduling-ownership (services)
For capabilities that are `workload_class: scheduled | event-driven | queue-driven | polling |
long-running | workflow | startup-shutdown | housekeeping`. Unlike routing, both legacy and
modern implementations are physically capable of picking up the same job/message instance —
selection is not per-request, it is per-instance ownership. An explicit **ownership claim**
mechanism determines which implementation is allowed to execute a given instance:

```
job/message instance ──▶ ownership claim (lock / claim table / flag)
                            ├─ granted to legacy  → legacy executes, modern skips
                            └─ granted to modern  → modern executes, legacy skips
```

Candidate claim mechanisms: distributed lock keyed by job/message ID (e.g. SQL Server
`sp_getapplock`, Redis lock), a claim/ownership table, competing-consumer semantics correctly
configured on the queue (only one consumer group active), or a feature flag that fully disables
the legacy scheduler for a given job class. **This mode is unsafe without one of these in
place** — see §2.

### Capability (primary/umbrella mode)
Applies routing and ownership concepts together at the vertical-slice/feature level. This is the
**default mode** whenever a capability spans both interactive and background entry points, or
when framing "this business capability, in totality, now belongs to modern" is architecturally
simpler than mixing per-entry-point strategies. Use `routing` or `scheduling-ownership` alone
only when a capability is unambiguously single-mode (web-only with no background entry points,
or background-only with no web entry points).

## 2. Selection heuristic

| `workload_class` | `entry_points` mix | `strangler_mode` |
| --- | --- | --- |
| `interactive` only | `http`/`webforms-page` only | `routing` |
| `scheduled`/`event-driven`/`queue-driven`/`polling`/`long-running`/`workflow`/ `startup-shutdown`/`housekeeping` only | `windows-service`/`scheduled`/`queue`/`file-watch` only | `scheduling-ownership` |
| mixed, or capability spans both interactive and background entry points | mixed | `capability` |
| n/a (`pattern: retire`) | n/a | `none` |

Document the outcome as **INFERENCE**, citing the `workload_class` and `entry_points` fields it
was derived from (`epistemics.md` §1).

## 3. Duplicate-execution danger and protections

If a scheduled job, queue consumer, or polling loop runs in **both** legacy and modern
simultaneously without protection, the workload executes twice per instance: duplicate charges,
duplicate emails, duplicate external calls, duplicate writes. This is the single most common way
a capability-level strangler migration silently corrupts production data.

**Mandatory prerequisite** (`guardrails.md` §7) before a modern implementation shares a workload
with legacy — record these in the boundary's `prerequisites[]`:

- **Idempotency keys** on every business operation the workload performs, so a duplicate
  execution is a safe no-op rather than a duplicate side effect.
- **Job claim/ownership** — a distributed lock or claim table making "exactly one implementation
  executes this instance" an enforced invariant, not a convention.
- **Correlation IDs** threaded through both paths, so shadow-mode comparison (§4) and post-
  incident forensics can tell which implementation processed which instance.
- The single-writer invariant is **documented and tested**, not just assumed — a differential
  test asserting "only one side wrote" belongs in the capability's test plan.

A `strangler_mode: scheduling-ownership` or `capability` boundary with a non-interactive entry
point and no duplicate-execution prerequisites listed fails the BOUNDARY gate
(`./boundaries.md` §6).

## 4. Shadow mode

For `migration_mode: shadow-then-switch` (default for `critical`/`high` criticality,
`DESIGN-BRIEF.md` §3): the modern implementation observes real production input and executes its
logic, but its production side effects (writes, external calls, emails) are suppressed or
diverted to a sandbox. Its output is compared against legacy's actual output using
**business-level observation**, never raw DB rows (audit columns, GUIDs, timestamps may
legitimately differ).

Requirements:
- **Dual-read** — both implementations see the same input (the routing/ownership mechanism from
  §1 duplicates input, not side effects).
- **Single-write** — only legacy produces real side effects during shadow; modern's writes are
  suppressed or redirected.
- **Comparison harness** — records divergences without blocking or altering legacy's behavior.

Exit criteria (switch out of shadow mode): divergence rate under an explicitly agreed threshold,
sustained over N observation cycles/time window — a measured, recorded result, never an asserted
"looks fine." Record the threshold and observation window in the boundary's testing notes when
known; otherwise register it as an `UNKNOWN-...` for the capability owner to set.

## 5. Migration adapters are temporary

Any translation layer built to bridge legacy and modern data/contract shapes during coexistence
(anti-corruption layer, legacy adapter) is **always temporary**. It has no place in the target
architecture and must be flagged for removal in the capability's Retirement Plan item
(`DESIGN-BRIEF.md` §6, `guardrails.md` §7: cutover follows shadow → switch → observe, and the
legacy path stays disabled-then-removed only after that). `./boundaries.md` §3 records this in
`prerequisites[]`; do not let an adapter go unflagged.
