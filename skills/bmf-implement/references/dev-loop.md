# Migration Dev Loop

The per-task loop `bmf-implement` runs for every task in the active wave's epics. It **executes**
designs already produced upstream — the differential harness
(`{bmf-skills-root}/bmf-characterize/references/differential.md`), the classification register
(`{bmf-skills-root}/bmf-characterize/references/strategy.md` §2), boundaries and adapters
(`{bmf-skills-root}/bmf-strategy/references/strangler.md`, `{bmf-skills-root}/bmf-architect/references/transitional.md`)
— it never re-derives them.

## 0. Claim the task

- Read the task's entry in `.model/backlog.json` (`backlog-item.schema.json`); confirm its
  `parent`→epic is in this run's `wave.epics` and every id in `depends_on` is already `done`
  (forward-only DAG, `DESIGN-BRIEF.md` §7). A dependency not yet `done` blocks this task — report
  it, never start out of DAG order.
- Claim by editing the task's checklist line inside its parent
  `07-backlog/stories/STORY-*.md` (tasks are checklists inside story files — BMad convention,
  never separate task files) to `in-progress` + owner + timestamp, mirrored to
  `.model/backlog.json`. This is a canonical-artifact edit: take a **section-level lock**
  (`artifact-protocol.md` §6 lock hierarchy, Task→Artifact→Section) scoped to this task's
  checklist line so sibling tasks in the same story file aren't blocked; on a version conflict,
  reload/rebase/retry (concurrency rule 5).
- If this task's boundary is `strangler_mode: scheduling-ownership` or `capability` sharing a
  workload with legacy, confirm the duplicate-execution prerequisites
  (`{bmf-skills-root}/bmf-strategy/references/strangler.md` §3) already hold, or that this task is exactly
  the one establishing them — never let a shared workload go live without them
  (`guardrails.md` §7).

## 1. Characterize — confirm the baseline is green

- Resolve the task's fixture(s) under `fixtures/<capability>/<scenario-id>/…` via its
  `capability`/boundary id.
- Run the harness's legacy-only leg first: invoke **legacy** against a freshly seeded
  `database.sql`, confirm it reproduces `expected.json` exactly. This is the baseline-green
  check — if legacy itself doesn't reproduce a `VALIDATED` fixture, **stop**: the fixture or the
  legacy environment has drifted. Raise an `UNKNOWN-*`; do not implement against a broken
  baseline.
- No fixture exists for this target → that is itself a finding (a characterization gap). Raise
  `UNKNOWN-*` and do not implement without one, unless the task is an Enabler/Spike explicitly
  exempt from behavioral-parity requirements (state which, and why).

## 2. Implement

- Write the modern implementation for exactly this task's scope — one axis of change at a time
  (`DESIGN-BRIEF.md` §2.4: runtime migration first; architecture/infrastructure changes wait for
  their own later task). Hosts stay thin adapters over application features (§2.5).
- Consult the `../patterns/*.md` file matching this task's migration shape, plus
  `bmf-pack-dotnet` for .NET Framework-specific mechanics — this file never restates tech
  specifics.
- No incidental "fixing" of unrelated code; no touching files outside this task/story's declared
  scope. Legacy code stays buildable and runnable — do not delete or disable a legacy path here
  (that is `bmf-cutover`/`bmf-retire`'s job, after shadow → switch → observe).

## 3. Differential test vs legacy

Run both harness legs against the identical seeded precondition: legacy (already green from
step 1) vs modern, then compare business-level observations using the comparison
semantics/tolerances the harness design recorded. Record `PASS | DIVERGENT | ERROR` per scenario.

## 4. Review

A delegated reviewer pass (independent tasks run this `PARALLEL_SAFE`) checks: one-axis-of-change
discipline, hosts-trigger-use-cases, no unrequested architecture changes, secrets redaction
(`guardrails.md` §2), and conformance to the pattern file used. The reviewer returns the
`artifact-protocol.md` §4 structured block; blocking findings go on this task's gate line — the
reviewer never silently fixes them itself.

## 5. Validate parity — classify every divergence

Any `DIVERGENT`/`ERROR` result is a finding, never an automatic verdict — classify it via
`{bmf-skills-root}/bmf-characterize/references/differential.md` "Divergence handling":

- Matches an approved change (`DEC-CHAR-*` `DECIDED`, fix option) → `PASS` with a change-note,
  not a regression.
- Matches `intentional`/`accidental-but-depended-upon`, or an undecided `definite-bug` → a
  regression; blocking finding; task returns to step 2. **Never silently changed and shipped**
  (`DESIGN-BRIEF.md` §2.6).
- Doesn't map to any known `CHAR-TARGET-*` → raise `UNKNOWN-*`; never guess a classification.

Parity is reached only when every scenario for this task is `PASS` or an approved change.

## 6. Done

- Flip the story checklist item + `.model/backlog.json` status to `done`; release the section
  lock.
- Write `artifacts/implementation/EPIC-xxx/TASK-xxx.md` (`ART-TASK-*`): summary, changed paths
  (never inlined diffs), fixtures used, differential result, reviewer findings, provenance
  (`producer`, `inputs`) per `artifact-protocol.md` §2.
- Return the structured findings block with `ARTIFACTS: [ART-TASK-...]`; no `GATE` line at task
  granularity — results roll up into the epic gate (below).

## Epic-level parallelism

Tasks within one epic with no `depends_on` edge between them run `PARALLEL_SAFE`
(`{bmf-skills-root}/bmf-orchestrator/references/delegation.md` §3); across epics, up to
`bmf_max_parallel_epics` epics run concurrently, each following this same loop independently.
Foundation-first: if a wave mixes Enabler and business-epic tasks, `depends_on` — not assumed
ordering — is what makes Enablers finish first. Section-level locks (§0) keep concurrent
checklist edits conflict-free; tasks in different stories/epics never contend.

## Rollup: epic → wave IMPLEMENTATION gate

As an epic's tasks all reach `done`, evaluate its `EPIC-xxx-IMPLEMENTATION-*` gate against
`SKILL.md`'s PASS/CONCERNS/FAIL criteria. Once every epic in `wave.epics` has PASSed or an
acknowledged `CONCERNS`, roll up one `WAVE-NN-IMPLEMENTATION-*` gate (same criteria, aggregated
across epics) — this is the gate `{bmf-skills-root}/bmf-orchestrator/references/state-machine.md` §2.12
transitions on.

## Output

`artifacts/implementation/*` per task, updated story checklists, `.model/backlog.json` status
mirror, `gates/EPIC-*-IMPLEMENTATION-*.md` + one `gates/WAVE-NN-IMPLEMENTATION-*.md`. Return
references only, never content (`artifact-protocol.md` §4/§7).
