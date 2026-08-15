# Dependency Modeling

Produces the working edge list that Validation (`./validation.md`) proves sound. Authoritative
edge shape is `{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/dependency.schema.json`
— this file explains how to elicit and classify edges against it; it does not restate the schema.

## 1. Inputs (context manifest, never the whole backlog)

Build one manifest per `artifact-protocol.md` §5:

```yaml
context:
  purpose: "Elicit dependency edges for EPIC-004"
  required: [ART-EPIC-004, ART-STORY-004.*, ART-BND-004]   # this epic's own items + its boundary
  optional: [ART-ARCH-..., ART-DEC-...]                    # architecture/decisions it may reference
  excluded: [ART-EPIC-001, ART-EPIC-002, ...]               # everything not plausibly related
```

`.model/backlog.json` is read once, centrally, to build a cheap **id + title + parent + capability
+ boundary** inventory (no descriptions, no acceptance criteria). That inventory — not the full
backlog — is what tells a delegate which other epics/stories plausibly relate to the one it is
modeling. No delegate ever receives the whole repository or the whole backlog content
(`artifact-protocol.md` §5, `guardrails.md` §5).

## 2. Delegation shape

Classify per `guardrails.md` §5:

- **PARALLEL_SAFE**: one delegate per epic (or per foundation-vs-capability cluster for small
  backlogs) proposes edges *for items inside that epic* — it may name a prerequisite in another
  epic, but it does not model that other epic's internal edges. Each delegate returns the
  `artifact-protocol.md` §4 structured block; `ARTIFACTS` carries the proposed edge list, not a
  committed artifact.
- **SEQUENTIAL**: merging all proposed edges into one list, deduplicating, and resolving any
  edge two delegates proposed with conflicting types, waits for every delegate to finish.

## 3. Edge types

Use the schema's `type` enum: `HARD, SOFT, ORDERING, TECHNICAL, DATA, BUSINESS, ENVIRONMENT,
RELEASE, MILESTONE, DECISION`. Elicitation guidance per type:

| Type | Model it when... |
| --- | --- |
| `HARD` | The dependent item cannot function without the prerequisite existing (a functional/API prerequisite). |
| `TECHNICAL` | A technical enabler (adapter, shared library, CI pipeline step) must exist first — usually a foundation-wave item. |
| `DATA` | A schema change, migration, or data seed must land before the dependent can run correctly. |
| `ENVIRONMENT` | An environment/infrastructure resource (queue, secret, provisioned host) must exist first. |
| `MILESTONE` | The dependent cannot start until a wave milestone `CLOSE`s (crossing a wave barrier). |
| `DECISION` | The dependent is blocked on a `DEC-...` entry with status `HUMAN_DECISION_REQUIRED`/`ARCHITECTURAL_DECISION_REQUIRED` — see §6. |
| `SOFT` | Doing the prerequisite first reduces rework/risk but the dependent is functionally possible without it. |
| `ORDERING` | A preferred human-readable sequence with no functional requirement — pair with `semantics: PREFERRED_ORDER`. |
| `BUSINESS` | A business/release-timing preference (e.g. "ship capability A's UI before capability B's" for a demo), not a technical necessity. |
| `RELEASE` | Tied to an external release train / compliance window, not a functional prerequisite. |

**`semantics`**: `BLOCKS` (default) is a real scheduling constraint; `PREFERRED_ORDER` records a
sequencing preference the scheduler does not enforce (`DESIGN-BRIEF.md` §7 keeps `sequence`
human-readable ordering strictly separate from `depends_on` machine semantics — `PREFERRED_ORDER`
edges are the DAG's way of carrying that preference without corrupting the machine semantics).

**`blocking` defaults** (schema): `HARD/TECHNICAL/DATA/ENVIRONMENT/MILESTONE/DECISION` default
`true`; `SOFT/ORDERING/BUSINESS/RELEASE` are per-planner — do not leave these ambiguous. Decide
and record `blocking: true|false` explicitly on every non-defaulting edge with a one-line reason;
never rely on silent default resolution for a judgment call.

## 4. Evidence per edge

Every edge's `reason` cites the `EVID-...` (and, where relevant, `DEC-...`/`UNKNOWN-...`) refs it
rests on (`epistemics.md` §3, `guardrails.md` §4). Label the edge FACT only if a backlog item or
architecture artifact states the prerequisite explicitly; otherwise it is an INFERENCE from
observed coupling (shared table, shared service, call graph, integration contract) and must say
so. An edge with no evidence ref is invalid — do not emit it; raise it as an
`UNKNOWN-...`/open question instead.

## 5. Container-dependency semantics

An edge whose `from` or `to` is an `EPIC-...` or `STORY-...` id means "depends on **all** leaf
tasks of that container" — the validator (`leafSet()` in `bmf-schedule.mjs`) expands it
automatically to every task/spike/enabler under it. This is a real, load-bearing expansion, not a
convenience shortcut to use freely — see §6 before writing one.

## 6. Minimum-actual-dependency principle

Before writing a container-level edge, ask: *does the dependent genuinely need the whole epic
done, or one specific task/story inside it?* A container edge silently serializes every leaf task
in that container against every leaf task in the dependent container — the leading cause of the
validator's `SAME_WAVE_EPIC_DEP` warnings and avoidable loss of parallelism. Rules:

- Prefer the smallest true prerequisite unit: `TASK-...` > `STORY-...` > `EPIC-...`.
- Model at epic granularity only when the prerequisite really is "this capability must be fully
  migrated first" (e.g. a shared foundation enabler epic that every business epic needs).
- When two epics share only one real coupling point (one task writes a table another task
  reads), edge those two tasks — not the two epics.

## 7. Decision / Unknown blocking edges

When a story or task cannot start until a `DEC-...` is decided or a high-severity `UNKNOWN-...`
resolves, model it explicitly so the DAG surfaces the stall — do not just leave it implicit in
the Decision Register's own `blocks` list:

1. Record the dependent item's id in the `DEC-...`/`UNKNOWN-...` entry's `blocks` array
   (`decision.schema.json` / `unknown.schema.json`).
2. Also emit a `DECISION`-type edge (`from: <DEC-id or UNKNOWN-id>, to: <dependent id>,
   blocking: true`) into the working edge list, so `bmf-schedule.mjs` includes it in the DAG and
   the schedule visibly stalls behind the decision rather than silently proceeding past it.
3. A high-severity `UNKNOWN-...` without a resolving Spike is itself a finding — surface it in
   `OPEN QUESTIONS / UNKNOWNS`, don't silently model around it.

## 8. Output

Merge all delegates' proposed edges (dedupe, resolve type conflicts) into one edge array
conforming to `dependency.schema.json`. Write:

- `.model/dependencies.json` — `{ "edges": [...] }`, the canonical machine input Validation and
  the scheduler consume directly.
- `04-migration/dependency-graph.json` — the registered canonical artifact copy (same edges, plus
  provenance: producer, inputs, generated_at); allocate its id from the registry
  (`ART-DEP-...`), lifecycle `DRAFT` until Validation passes.

Do not proceed to Validation with edges still carrying unresolved evidence gaps — resolve or
register them as `UNKNOWN-...` first.
