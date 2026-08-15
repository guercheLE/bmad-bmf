# Stories

Generates stories for one **validated** epic at a time (`references/validation.md` §2 gates
entry into this file). Each story must be **independently valuable and independently
verifiable** — it delivers a testable increment on its own, not a fragment that only means
something bundled with siblings.

## 1. Inputs (context manifest, per epic)

```yaml
context:
  purpose: "Generate stories for EPIC-0xx"
  required:
    - ART-EPIC-0xx               # the validated epic
    - ART-CAP-0xx                # its source capability
    - ART-BND-0xx                # its source boundary (strategy/testing/risk/prerequisites)
  optional:
    - DEC-...                    # decisions touching this epic's target host or semantics
    - UNKNOWN-...                # open unknowns on this boundary
  excluded:
    - <raw repository files>
    - <other epics' capabilities/boundaries>
```

## 2. Per-capability lifecycle template

Stages, in order (`DESIGN-BRIEF.md` §6, `backlog-item.schema.json` `lifecycle_stage` enum):

```
DISCOVER → CHARACTERIZE → ISOLATE → IMPLEMENT → VERIFY → SHADOW → SWITCH → OBSERVE → RETIRE
```

**Not every capability needs every stage.** Derive which stages this epic's boundary requires —
never generate a stage the boundary doesn't evidence a need for, and never skip a stage the
boundary requires:

| Stage | Include when | Skip when |
| --- | --- | --- |
| DISCOVER | Always (confirm the boundary's `legacy` block still matches evidence; surface any drift as an `UNKNOWN-...`) | Never |
| CHARACTERIZE | `boundary.testing.characterization != "not-applicable"` | `not-applicable` |
| ISOLATE | `boundary.strategy.pattern != "retire"` (build the seam/adapter named in `boundary.prerequisites[]`) | `pattern: retire` |
| IMPLEMENT | `boundary.strategy.pattern != "retire"` | `pattern: retire` |
| VERIFY | `boundary.strategy.pattern != "retire"` (contract/differential/integration per `boundary.testing`) | `pattern: retire` |
| SHADOW | `boundary.strategy.migration_mode == "shadow-then-switch"` | `direct-switch` / `parallel-run` |
| SWITCH | `boundary.strategy.pattern != "retire"` (ownership transfer; direct-switch stories still switch, they just skip the shadow comparison) | `pattern: retire` |
| OBSERVE | `boundary.strategy.pattern != "retire"` (production validation window before legacy path disables) | `pattern: retire` |
| RETIRE | Always — every legacy component gets a Retirement Plan item (`DESIGN-BRIEF.md` §6) | Never |

For `boundary.strategy.pattern == "retire"`: generate only **DISCOVER** (confirm dead/duplicate,
cite the evidence already on the boundary) and **RETIRE**.

One story normally covers one stage. Combine adjacent stages into a single story only when the
boundary's `risk.level` is `low` and the combination is still independently verifiable (e.g.
ISOLATE+IMPLEMENT for a trivial `extract-and-port`) — document the combination's rationale in the
story; never combine SHADOW with SWITCH (the shadow comparison must complete and be reviewed
before ownership transfers, `guardrails.md` §7).

## 3. Story fields

Populate `backlog-item.schema.json` (`kind: story`):

- `id` — `STORY-<epic-seq>.<story-seq>`, allocated centrally.
- `parent` — the `EPIC-...` id.
- `capability` / `boundary` — inherited from the epic.
- `lifecycle_stage` — from §2.
- `title` — stage + capability, e.g. "Characterize Customer Registration validation rules".
- `description` — what this story delivers and why it's independently valuable.
- `acceptance_criteria[]` — **Given/When/Then**, one or more per story:
  ```
  Given <legacy behavior observed in EVID-00127>
  When <the modern implementation / characterization harness runs the same input>
  Then <the same business-level observation results (or: the same intentional behavior change
       is documented per DESIGN-BRIEF.md §2 point 6)>
  ```
  Every acceptance criterion that asserts behavioral equivalence cites the `EVID-...` it
  preserves; every criterion that asserts an intentional behavior change cites the classification
  decision (intentional / accidental-but-depended-upon / definite-bug-fixed) from
  characterization.
- `rollback` — required before the story can reach Ready (§5); inherited from
  `04-migration/rollback-strategy.md` for this boundary, specialized to what this story's stage
  actually changes (a DISCOVER story's rollback may be "no-op, read-only"; a SWITCH story's
  rollback must name the router-revert/feature-flag/ownership-release mechanism).
- `evidence[]` — `EVID-...` refs this story's acceptance criteria rest on, `minItems: 1` unless
  the story is a pure Spike (see §4).
- `unknowns[]` — any `UNKNOWN-...` this story surfaces or depends on.
- `status: "proposed"`.

## 4. Spikes and Enablers

- **Spike** (`kind: spike`, id `SPIKE-...`): created whenever a story's stage cannot be
  populated without resolving a high-severity `UNKNOWN-...` first (`epistemics.md` §4). The Spike
  is a time-boxed investigation task, never a disguised implementation story — its acceptance
  criterion is "the unknown is resolved and `resolved_finding` recorded", not a feature delivered.
  Set the blocked story's `depends_on` to include the `SPIKE-...` id, and set the
  `UNKNOWN-...`'s `blocks[]` to include the story. Never fabricate certainty in place of a Spike.
- **Enabler** (`kind: enabler`, id `ENABLER-...`): infrastructure work that delivers no business
  capability directly — the decomposition of a Wave-0 foundation epic (`references/epics.md` §3)
  into concrete buildable units (e.g. "Provision Testcontainers SQL Server harness in CI",
  "Implement correlation-ID propagation middleware"). Enablers follow the same DoR/DoD discipline
  as stories (§5) but typically only need a subset of lifecycle stages (usually IMPLEMENT +
  VERIFY; RETIRE only if the enabler itself replaces a legacy mechanism).

## 5. Definition of Ready / Definition of Done

Both checklists are written **inside the story file** as literal markdown checklists — this is
what a story's Ready/Done status means; do not shortcut by referencing the list without
instantiating it per story.

**Definition of Ready** (`DESIGN-BRIEF.md` §6) — every item checked before a story leaves
`proposed`:

```markdown
## Definition of Ready
- [ ] Capability identified (`CAP-...`)
- [ ] Entry points enumerated
- [ ] Dependencies identified (`depends_on`, other stories/epics/decisions)
- [ ] Database dependencies identified
- [ ] Integrations identified
- [ ] Characterization strategy defined (or explicitly not-applicable, per boundary.testing)
- [ ] Migration boundary referenced (`BND-...`)
- [ ] Rollback strategy defined
- [ ] Acceptance criteria written (Given/When/Then)
- [ ] Unresolved decisions identified (`DEC-...` refs, if any, with blocking noted)
```

**Definition of Done** (`DESIGN-BRIEF.md` §6) — every item checked before a story moves to
`done`:

```markdown
## Definition of Done
- [ ] Implementation complete
- [ ] Unit tests pass
- [ ] Integration tests pass
- [ ] Testcontainers tests pass (where boundary.testing.testcontainers is non-empty)
- [ ] Differential tests pass (where boundary.testing.differential is required)
- [ ] Observability in place (logging/telemetry/correlation IDs for this story's surface)
- [ ] Production validation complete (where the stage is SHADOW/SWITCH/OBSERVE)
- [ ] Ownership switched (where the stage is SWITCH)
- [ ] Rollback verified
- [ ] Legacy path disabled/retired (where the stage is RETIRE)
```

A DoD item that does not apply to this story's stage is marked `[x] N/A — <reason>`, never
silently omitted from the file.

## 6. Tasks — checklist inside the story file (BMad convention)

Tasks are **never separate files**. Inside the story file, after the acceptance criteria and
DoR/DoD, add a task checklist:

```markdown
## Tasks
- [ ] TASK-014.002.001 — Write characterization test for validation rule set (EVID-00127)
- [ ] TASK-014.002.002 — Stand up Testcontainers SQL Server fixture for this capability
- [ ] TASK-014.002.003 — Capture golden-master fixtures (input.json/database.sql/expected.json)
```

For the scheduler, mirror the same tasks into `.model/backlog.json` as `backlog-item.schema.json`
objects (`kind: task`, `parent: STORY-...`) carrying the fields the checklist line does not:
`duration` (three-point estimate, working days), `resources[]` (role types), `depends_on[]`
(other task/story ids), `parallelizable`. The LLM produces the decomposition, dependencies,
estimates, and resource needs; it never invents dates — that division of labor is
`bmf-schedule`'s (`DESIGN-BRIEF.md` §7).

## 7. Retirement Plan

Every RETIRE-stage story instantiates the full Retirement Plan checklist for the legacy
component(s) it retires (`DESIGN-BRIEF.md` §6):

```markdown
## Retirement Plan
- [ ] Switch — ownership/traffic fully on the modern implementation
- [ ] Observe — production validation window complete, no rollback triggered
- [ ] Disable — legacy path disabled (feature flag off / router rule removed / job unscheduled)
- [ ] Remove references — call sites, config, scheduled jobs pointing at the legacy component removed
- [ ] Delete — legacy code/config/DB objects removed
```

If one boundary's legacy footprint spans multiple distinct legacy components (e.g. a Windows
Service plus a shared library), the RETIRE story lists one Retirement Plan block per component,
or splits into multiple RETIRE stories when the components retire on different timelines —
document which, citing the boundary's `legacy` block.

## 8. Delegation

Story generation for one epic is `SEQUENTIAL` internally (stages within a capability have real
ordering dependencies), but **generation across epics is `PARALLEL_SAFE`** once each epic is
independently validated (`references/validation.md` §2) — fan out one `story-generation-analyst`
per epic, each scoped to that epic's own manifest (§1). No analyst reads another epic's
capability/boundary. A `SEQUENTIAL` reconciliation step commits IDs and resolves any cross-epic
`depends_on` reference that only becomes resolvable once both epics' stories exist (rare; most
cross-epic dependencies were already seeded at the epic level in `references/epics.md` §4).

## 9. Registration

Allocate `STORY-...`/`TASK-...`/`SPIKE-...`/`ENABLER-...` IDs centrally. Validate every object
against `backlog-item.schema.json` before registering. Write:

- `07-backlog/stories/STORY-xxx.yyy.md` — one file per story (DoR, acceptance criteria, DoD,
  Tasks checklist, Retirement Plan block where applicable).
- Update the owning `07-backlog/epics/EPIC-xxx.md`'s story list.
- `.model/backlog.json` — append each story, spike, enabler, and task as a
  `backlog-item.schema.json` object.

Update `registry/index.json` atomically. Hand the validated story set to
`references/validation.md` §3 before task extraction is trusted for scheduling.
