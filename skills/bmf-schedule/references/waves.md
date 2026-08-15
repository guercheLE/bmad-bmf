# Wave Design (SCHEDULE, step 1)

Groups validated epics from `.model/backlog.json` into sequential migration waves and defines
each wave's milestone, conforming to `wave.schema.json` and `milestone.schema.json`
(`{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/`). This step produces the
**input** the deterministic tool consumes (`.model/waves.json`) — it does not compute any date;
that is `./scheduling.md`'s job.

## 1. Precondition

`DEPENDENCY` gate `PASS` or acknowledged `CONCERNS`; `.model/dependencies.json` and
`.model/backlog.json` resolve in the registry. Also read (already produced upstream, never
re-derived here):

- `02-capabilities/capabilities.json` — `business_criticality` per capability.
- `04-migration/boundaries.json` — `risk.score` / `risk.level` per boundary (one per capability).
- `04-migration/risks.md` — the risk rollup, for quick reference.

## 2. Context manifest

```yaml
context:
  purpose: "Design wave grouping for the migration program"
  required: [ART-DEP-* (dependency graph), ART-EPIC-* (all epics), ART-CAP-*, ART-BND-*]
  optional: [ART-EVID-* backing foundation/criticality classification]
  excluded: [raw repository files, story/task-level detail beyond epic rollups]
```

Wave design operates at **epic granularity only** — never reads task-level detail; that stays in
`.model/backlog.json` for the deterministic tool to consume directly.

## 3. Dependency-level computation (facts, not inference)

1. Build an **epic-level DAG** from `.model/dependencies.json`: for every blocking edge
   (`HARD`/`TECHNICAL`/`DATA`/`ENVIRONMENT`/`MILESTONE`/`DECISION` — `DESIGN-BRIEF.md` §7)
   between tasks belonging to different epics (resolve each task to its epic via
   `parent` chain), add an epic-level edge `epic(from) → epic(to)`. Non-blocking types
   (`SOFT`/`ORDERING`(preferred)/`BUSINESS`/`RELEASE`) never enter this graph.
2. `level(epic) = 0` if it has no incoming epic-level edge; otherwise
   `level(epic) = 1 + max(level(prerequisite epics))`.
3. This must already be a DAG — `bmf-dependencies` rejected cycles and backward edges upstream.
   If an epic-level cycle appears here anyway (a gap in upstream validation), stop and report
   `RECOVERY` naming the cycle; do not attempt to break it silently.

Label `level(epic)` as **FACT** (directly derived from the validated DAG). Everything from here
is **INFERENCE** built on that fact.

## 4. Grouping heuristic (INFERENCE — cite the facts it rests on)

1. **Foundation first** (`DESIGN-BRIEF.md` §2): every epic with `foundation: true` is pinned to
   Wave 0 (or, if foundation epics span multiple dependency levels among themselves, to Wave 0,
   Wave 0b, … — as many leading foundation-only waves as needed to respect their own levels).
   No business-capability epic may share a wave with, or precede, any foundation wave.
2. For each subsequent dependency level, collect its ready epics (all prerequisite epics already
   placed in an earlier wave) and order them by:
   1. `business_criticality` descending (`critical > high > medium > low`, from
      `capabilities.json`) — deliver highest-value capabilities earliest.
   2. `risk.level` ascending as a tiebreaker within equal criticality — build delivery confidence
      on lower-risk work before harder items at the same priority tier.
   3. `sequence` (human ordering) as the final tiebreaker.
3. **Batch size**: split each level's ordered list into waves of at most
   `bmf_max_parallel_epics` epics. If a level has more ready epics than the cap, later batches
   become subsequent waves at the same effective dependency depth (still respecting the
   forward-only invariant — batches don't reorder cross-level edges, only cap how many
   same-level epics share one wave).
4. **Risk concentration guard**: avoid placing more than one `critical`-risk-level epic in the
   same batch when splitting is otherwise unnecessary — a wave carrying multiple critical-risk
   epics concentrates milestone blast radius. Move the lower-priority critical epic to the next
   batch and note the rationale.
5. This is a heuristic, not an optimizer — when two orderings are equally defensible, pick one,
   document it as INFERENCE with the facts cited (criticality, risk, level), and move on. The
   deterministic tool (step 2) is what actually proves the resulting schedule is valid and
   efficient; this step only proposes a grouping for it to check.

## 5. Per-wave fields (`wave.schema.json`)

- `id` (`W<seq>`), `sequence`, `name` (short, e.g. "Foundation", "Customer"), `kind`
  (`foundation | capability | retirement` — `retirement` only for a trailing wave containing
  solely legacy-decommission Enablers with no remaining capability work), `epics` (the batch from
  §4), `predecessor` (prior wave id, for an explicit barrier chain), `gate`
  (`WAVE-<NN>-MILESTONE`, referencing the *previous* wave's milestone as this wave's entry gate).
- `entry_criteria`: prior milestone `CLOSED` (or "Repository analyzed / Backlog approved" for
  W0), plus any capability-specific prerequisite (e.g. an unresolved `DEC-...` this wave's epics
  depend on — reference it, don't resolve it here).
- `exit_criteria`: business-observable outcomes for this wave's capabilities — "Customer
  capabilities validated in production", "Legacy customer paths disabled" — drawn from each
  epic's parent boundary's `migration_mode` and the per-capability Definition of Done
  (`DESIGN-BRIEF.md` §6), never generic filler.

## 6. Milestone definition (`milestone.schema.json`)

One milestone per wave, `id: M<seq>` matching the wave's `sequence`, `wave: W<seq>`,
`state: OPEN` (state transitions to `VALIDATING`/`PASS`/`FAIL`/`CLOSED` later, in `bmf-validate` —
this step only opens it). Select `required_checks` from the schema's fixed enum, driven by the
wave's composition:

| Always included | Foundation wave adds | Capability wave adds (per epic's boundary) |
| --- | --- | --- |
| `all-epic-tasks-complete`, `no-blocking-defects` | `automated-tests-passing`, `integration-tests-passing`, `observability-validated`, `rollback-procedure-validated` | `characterization-differential-passing` (if any boundary requires `differential`), `migration-validation-complete`, `production-deployment-complete`, `post-deployment-verification-complete`, `legacy-functionality-retired-or-disabled`, `data-reconciliation-complete` (if any boundary shares DB state with legacy), `performance-validated`/`security-validated` (if any boundary's `business_criticality` is `critical`/`high`) |

`decided_at`/`decided_by`/`check_results` stay empty here — they're filled in by `bmf-validate`
at the milestone transaction, never by this skill.

## 7. Registration

Allocate wave/milestone identity through the registry (IDs are stable once committed —
`artifact-protocol.md` §1). Write:

- `.model/waves.json` — array of `wave.schema.json` objects (the tool's direct input; array or
  `{waves: [...]}` both accepted).
- `08-planning/waves/wave-NN.md` — one human-readable file per wave: name, kind, epic list with
  one-line rationale each (criticality/risk cited), entry/exit criteria, milestone
  `required_checks`.

Do not write `08-planning/schedule.json` or any `.mmd` file here — those only exist after
`./scheduling.md` runs the deterministic tool.

## 8. Handoff

Once every epic in `.model/backlog.json` resolves to exactly one wave and foundation-first holds,
proceed to `./scheduling.md`. If a foundation-first violation or an unresolved epic remains after
one revision pass, report `RECOVERY` rather than forcing a placement.
