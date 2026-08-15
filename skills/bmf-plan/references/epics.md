# Epics

Epics are **business capabilities or genuine foundations** — the migration unit that groups
stories into something a stakeholder recognizes as one deliverable. An epic is never a
technical-shape unit sliced along file type, project, or layer.

> **Not an epic:** "Convert all `.csproj` to SDK-style", "Upgrade all NuGet packages", "Refactor
> the `Services` folder".
> **Is an epic:** "Customer Registration" (business capability, from `CAP-014`), "Wave-0 Test &
> Observability Foundation" (genuine foundation, shared by every downstream epic).

## 1. Inputs (context manifest, `artifact-protocol.md` §5)

```yaml
context:
  purpose: "Cluster capabilities and boundaries into epics for the BACKLOG gate"
  required:
    - ART-CAP-*                 # capabilities.json (kind, entry_points, criticality, evidence)
    - ART-BND-*                 # boundaries.json (strategy, risk, prerequisites, dependencies)
    - 02-capabilities/context-map.md   # observed domain relationships
  optional:
    - DEC-...                   # Decision Register entries that may gate an epic
    - UNKNOWN-...                # open unknowns touching a capability's boundary
  excluded:
    - <raw repository files>    # forbidden — epics are derived from capability/boundary artifacts
```

If a required artifact is missing or unresolved in the registry, stop and report `RECOVERY`
naming the gap — do not approximate from partial inputs.

## 2. Business epics — clustering

Default: **one epic per capability** (`CAP-... kind: business`). Merge two or more capabilities
into a single epic only when the boundary artifacts show tight coupling that makes independent
delivery meaningless — cite the evidence:

- Both capabilities' boundaries share the same `target.feature` or an inseparable data
  transaction (shared DB objects flagged in `context-map.md`'s shared-kernel relationships), or
- One boundary's `dependencies[]` names the other and the coupling is bidirectional/synchronous.

Never merge purely for convenience or to shrink the epic count — an oversized epic hides slack
and hides risk. Label the merge decision **INFERENCE**, citing the `BND-...`/`CAP-...` refs it
rests on.

Each business epic carries:

- `capability` — the source `CAP-...` id (or ids, if merged — extend the schema's `capability`
  field usage informally in `description`, since `backlog-item.schema.json` models one primary
  capability per epic; record additional merged capabilities in `description` and evidence).
- `boundary` — the source `BND-...` id.
- `foundation: false`.
- `description` — the business outcome, not the technical change ("Customers can self-register
  online with the same validation rules as today").
- `evidence[]` — inherited from the capability/boundary, `minItems: 1`.

## 3. Foundation epics — Wave-0 clustering

Foundation epics come from two sources, both required to be evidenced, never invented from
process boilerplate:

1. **`CAP-... kind: shared-enterprise`** capabilities already tagged foundation-first by
   `bmf-strategy` (`capability-mapping.md` §3).
2. **Cross-cutting prerequisites** repeated across multiple boundaries' `prerequisites[]` (e.g.
   duplicate-execution protection needed by three different `scheduling-ownership` boundaries) —
   when the same prerequisite recurs across ≥2 boundaries, cluster it into one shared foundation
   epic instead of leaving it duplicated inside each capability's stories. Cite every boundary
   that named it.

The **canonical Wave-0 foundation set** (`DESIGN-BRIEF.md` §2) — create the epic whenever the
evidence shows the target program needs it (do not fabricate an epic for a concern the recon/
architecture evidence never touched):

| Foundation epic | Typical trigger evidence |
| --- | --- |
| Test infrastructure & Testcontainers baseline | Any boundary with `testing.testcontainers[]` non-empty |
| Observability (logging, telemetry, correlation IDs) | Any boundary with `strangler_mode: capability\|scheduling-ownership`, or `migration_mode: shadow-then-switch` (comparison needs correlation) |
| CI/CD pipeline for the target host | Any boundary with a `target.host` resolved (not a pending `DEC-...`) |
| Strangler routing infrastructure | Any boundary with `strangler_mode: routing\|capability` |
| Idempotency / duplicate-execution protection | Any boundary with `strangler_mode: scheduling-ownership\|capability` and a non-interactive entry point (`guardrails.md` §7 — mandatory prerequisite) |
| Auth/authz foundation | Any boundary whose legacy entry points include authenticated routes carried into the target host |

Each foundation epic carries:

- `foundation: true`.
- `capability` — the source `CAP-...` when derived from a `shared-enterprise` capability;
  omit when derived purely from clustered prerequisites (record the triggering `BND-...` ids in
  `evidence[]`/`description` instead).
- `description` — what capability-independent capability this unblocks, and which business
  epics depend on it.
- `evidence[]` — every `CAP-.../BND-...` ref that justified creating it, `minItems: 1`.

## 4. Cross-epic dependency seeding

For every business epic that consumes a foundation epic's output (per the trigger table in §3),
record `depends_on: [ENABLER-epic-id-or-EPIC-id]` on the business epic. This is the seed
`bmf-dependencies` builds the full DAG from — do not attempt cycle detection or wave assignment
here (`DESIGN-BRIEF.md` §7 — that is the deterministic scheduler's job). Never set the `wave`
field on any epic in this phase; only `foundation` is set. Business-epic-to-business-epic
`depends_on` edges come only from the `dependencies[]` already recorded on their boundaries —
never invented here.

## 5. Delegation

Epic clustering synthesis is a single `SEQUENTIAL` step (concurrency rule 2 — one writer commits
canonical epics; do not let parallel drafts race on ID allocation). Evidence-gathering per
candidate epic (re-reading the relevant `CAP-.../BND-...` slices, checking the context-map for
merge/foundation triggers) may fan out `PARALLEL_SAFE` per domain, each with a manifest scoped to
that domain's capabilities/boundaries only; a single `epic-synthesis-analyst` reconciles the
fan-out into the committed epic set.

Example manifest for one domain's fan-out:

```yaml
context:
  purpose: "Evaluate epic clustering for the Billing domain"
  required: [ART-CAP-014, ART-CAP-015, ART-BND-014, ART-BND-015]
  optional: [ART-CTXMAP-BILLING]
  excluded: [capabilities/boundaries outside the Billing domain]
```

## 6. Registration

Allocate `EPIC-...` IDs centrally (`registry.allocate("EPIC")`). Validate every object against
`backlog-item.schema.json` (`kind: epic`) before registering — a schema violation is re-derived,
never silently patched by dropping the offending field. Write:

- `07-backlog/epics/EPIC-xxx.md` — one file per epic: summary, `capability`/`boundary` refs,
  `foundation` flag, `description`, `evidence[]`, `depends_on[]`, and a story list placeholder
  (`references/stories.md` fills this in once that epic's stories are generated and validated).
- `07-backlog/program.md` — program-level rollup: epic count, foundation vs business split, one
  line per epic (id, title, foundation flag, capability/boundary refs) — no wave numbers (not yet
  assigned).
- `.model/backlog.json` — append each epic as a `backlog-item.schema.json` object
  (`kind: "epic"`).

Update `registry/index.json` atomically (temp file → fsync → rename,
`artifact-protocol.md` §6 rule 12). Hand the validated epic set to
`references/validation.md` §2 before any story generation begins — stories are never generated
against an unvalidated epic.
