# Validation & Progressive Generation

The backlog is generated **progressively, one level at a time, each level validated before the
next is generated** — never epics, stories, and tasks produced in a single undifferentiated pass.
This keeps context bounded (`artifact-protocol.md` §7) and keeps a malformed epic from
propagating malformed stories underneath it.

## 1. Generation order (binding)

```
generate epics (epics.md) → validate epics (§2)
  → for each validated epic, in parallel: generate its stories (stories.md) → validate that
    epic's stories (§3)
  → extract tasks from validated stories into .model/backlog.json (§4)
  → whole-backlog validator (§5)
  → BACKLOG gate (§6)
```

An epic whose stories fail validation is regenerated for that epic only — sibling epics that
already passed are not re-run. A story that fails validation is regenerated for that story only.
Never patch a schema violation by silently dropping the offending field; re-derive it.

## 2. Epic-level validation (gate before any story generation)

For every epic produced by `epics.md`, before delegating story generation:

- Validates against `backlog-item.schema.json` (`kind: epic`) — required fields present,
  `id` pattern correct, `foundation` boolean set explicitly (never left implicit).
- `evidence.length >= 1`.
- Business epics (`foundation: false`) reference exactly one `capability`/`boundary` pair (or
  document a cited merge per `epics.md` §2).
- Foundation epics (`foundation: true`) cite the trigger evidence from `epics.md` §3 — reject an
  epic whose only justification is "this seems like good practice" with no `CAP-.../BND-...`
  citation.
- No epic has a `wave` field set (wave assignment is `bmf-schedule`'s exclusive write — an epic
  with `wave` populated here is a defect, reject and strip it).
- Business-capability epics that trigger a foundation epic per `epics.md` §3's table carry the
  corresponding `depends_on` edge.

Only epics that pass move to story generation. Report which epics were rejected and why, in the
structured findings block — never silently drop a rejected epic from the count.

## 3. Story-level validation (gate before task extraction, per epic)

For every story produced for a validated epic:

- Validates against `backlog-item.schema.json` (`kind: story|spike|enabler`).
- `lifecycle_stage` is one this capability's boundary actually requires, per `stories.md` §2's
  table — a story with a stage the boundary doesn't evidence (e.g. a SHADOW story under
  `migration_mode: direct-switch`) is rejected.
- Every RETIRE-stage story instantiates the full Retirement Plan checklist (`stories.md` §7).
- `acceptance_criteria[]` is non-empty and in Given/When/Then shape; every criterion asserting
  behavioral equivalence cites an `EVID-...`.
- `rollback` is set (non-empty) — a story cannot be Ready without it (`guardrails.md` §7).
- The Definition of Ready checklist is present and instantiated (not just referenced) in the
  story file; unresolved `DEC-...`/`UNKNOWN-...` items are listed, not silently assumed resolved.
- The Definition of Done checklist is present with every N/A item's reason stated.
- Spikes (`kind: spike`) reference the `UNKNOWN-...` they resolve; the unknown's `blocks[]`
  includes the story/task that depends on it.

## 4. Task extraction

Once an epic's stories pass §3, extract its `## Tasks` checklists into `.model/backlog.json`
entries (`kind: task`, `parent: STORY-...`). This is a mechanical extraction step — a
deterministic pass, not a re-derivation — that additionally requires `duration`, `resources[]`,
and `depends_on[]` to already be present on each task (populated when the story was generated per
`stories.md` §6). A task missing an estimate or resource type is a story-generation defect: send
that story back to `stories.md`, do not fabricate a plausible-looking estimate here
(`DESIGN-BRIEF.md` §7 — the LLM produces decomposition/dependencies/estimates, but every one of
them must trace to the story that proposed it, never invented at extraction time).

## 5. Whole-backlog validator

After every epic/story/task in scope has passed §§2–4, run the final check
(`DESIGN-BRIEF.md` §11): **"If a team executed this backlog exactly as written, would the legacy
system actually be retired?"** Concretely, reject (findings, not silent fixes) when any of the
following hold across the assembled `.model/backlog.json`:

- **Orphan DB dependency** — a `database_objects` entry on some capability that no story's
  evidence or task references anywhere in the backlog.
- **Jobless service workload** — a `workload_class` other than `interactive` with no story
  covering IMPLEMENT/VERIFY for it (a scheduled/queue-driven/etc. capability whose backlog is
  silently missing the work to actually run it).
- **Integration without contract tests** — a capability with `external_integrations` non-empty
  whose boundary requires `testing.contract: required` but no story/task produces a contract
  test.
- **Capability without characterization** — `boundary.testing.characterization: required` with
  no CHARACTERIZE story present.
- **Story without rollback** — any story missing `rollback` (should already be caught at §3;
  re-check at the whole-backlog level in case a later edit dropped it).
- **Legacy component without a retirement item** — any legacy entry point/service/DB object named
  in a boundary's `legacy` block with no RETIRE-stage story's Retirement Plan referencing it.
- **Missing ADR** — an architectural choice `bmf-architect` recorded as needing an ADR
  (`03-target/architecture.md`) that no epic/story cites.
- **Assumed frontend** — any story that hardcodes a frontend framework choice where
  `bmf_frontend_strategy: user-choice` and the corresponding `DEC-FRONTEND-...` is still
  `HUMAN_DECISION_REQUIRED` (the story must depend on the decision, never assume an answer).

Each violation becomes a blocking finding on the BACKLOG gate, not a silent autofix — the backlog
is sent back to the offending epic/story's generation step.

## 6. BACKLOG gate

Evaluate against `gate.schema.json` (`{project-root}/_bmad/bmf/bmf-orchestrator/references/
schemas/gate.schema.json`), `gate: BACKLOG`. `PASS` requires:

- Every epic passed §2; every story/spike/enabler passed §3; task extraction (§4) completed with
  no missing estimate/resource.
- The whole-backlog validator (§5) raised no unresolved blocking finding.
- Every `07-backlog/epics/EPIC-xxx.md` file's story list matches `.model/backlog.json` exactly
  (no drift between the human-readable tree and the machine mirror).

`FAIL` blocks the transition to `bmf-dependencies`; `CONCERNS` requires explicit orchestrator
acknowledgment recorded on the gate artifact (`guardrails.md` §8) — typically used when a
non-blocking `UNKNOWN-...`/`DEC-...` remains open but nothing currently in scope depends on it.
Persist the gate under `gates/`.

## 7. Delegation summary

| Step | Parallelism | Subagent role |
| --- | --- | --- |
| Epic clustering | domain fan-out `PARALLEL_SAFE`, commit `SEQUENTIAL` | `epic-synthesis-analyst` |
| Epic validation | `SEQUENTIAL` (single validator over the committed set) | `backlog-validator` |
| Story generation | per-epic `PARALLEL_SAFE` | `story-generation-analyst` (one per epic) |
| Story validation | per-epic `PARALLEL_SAFE`, matching generation fan-out | `backlog-validator` |
| Task extraction | per-epic `PARALLEL_SAFE` | `backlog-validator` (mechanical, no new LLM judgment) |
| Whole-backlog validator | `SEQUENTIAL` (needs the full assembled set) | `backlog-validator` |

Every delegated task passes a context manifest scoped to its epic/domain (`artifact-protocol.md`
§5) and returns the structured findings block (`artifact-protocol.md` §4) — no subagent ever
receives the whole repository or the whole artifact store.
