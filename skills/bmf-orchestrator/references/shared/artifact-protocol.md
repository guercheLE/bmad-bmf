# BMF Artifact Protocol

The artifact model is the communication protocol between BMF agents. Natural language is for
users, exceptions, and approvals; machine-to-machine communication is **structured artifacts
exchanged by reference**. This file is the single source of truth — skills reference it, they
do not restate it.

## 1. Identity

- Canonical identity is the **stable artifact ID**: `ART-<FAMILY>-<seq>` (e.g. `ART-RECON-003`,
  `ART-ARCH-0042`). Backlog items use their own ID families (`EPIC-003`, `STORY-003.002`,
  `TASK-003.002.004`, `SPIKE-017`, `DEC-001`, `UNKNOWN-014`, `EVID-00127`).
- File path + line range is **location metadata**, never identity. Lines shift; IDs do not.
- One file may hold many artifacts (registry maps ID → file + start/end line).
- IDs and sequence numbers are allocated centrally by the registry (`registry.allocate(family)`).
  Agents propose items; the planner/orchestrator assigns IDs. Once committed, IDs and
  wave/epic/task numbering are immutable.

## 2. Registry entry

Registry lives at `{bmf_output_folder}/registry/index.json`. Each entry conforms to
`../schemas/artifact-ref.schema.json`:

```yaml
id: ART-ARCH-0042
type: architecture-decision          # see schemas for the type vocabulary
version: 3
status: validated                    # draft | review | validated | approved | superseded
location:
  file: artifacts/architecture.md    # relative to bmf_output_folder
  start_line: 418
  end_line: 476
producer:
  agent: migration-architect
  workflow: bmf-architect
inputs: [ART-SYSTEM-001, ART-CAP-031, ART-EVID-1182]
supersedes: [ART-ARCH-0038]
hash: <sha256 of the artifact slice>
created_at: <ISO-8601>
```

Lifecycle: `DRAFT → REVIEW → VALIDATED → APPROVED → SUPERSEDED`. A committed canonical version
is immutable; changes produce a new version (old versions retained — decisions change as the
team learns, and history must survive).

## 3. Reference syntax

| Form | Example | Use |
| --- | --- | --- |
| Minimal | `ART-ARCH-0042` | default hand-off |
| Versioned | `ART-ARCH-0042:v3` | when a specific version matters |
| Located | `ART-ARCH-0042 @ artifacts/architecture.md#L418-L476` | human convenience; the registry re-resolves lines |

## 4. Returning results (mandatory contract)

An agent finishing a delegated task returns **references + a compact structured block**, never
artifact contents, never reasoning transcripts:

```
SUMMARY: <≤5 lines>
FACTS: [EVID-... refs]
EVIDENCE: [EVID-... refs]
RISKS: [refs or one-liners]
RECOMMENDATIONS: [refs]
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-... refs]
ARTIFACTS: [ART-... refs produced]
GATE: <gate id + PASS|CONCERNS|FAIL> (when the task closes a phase)
```

## 5. Context manifests (lazy loading)

Delegation passes a manifest, not content:

```yaml
context:
  purpose: "Implement EPIC-004 / STORY-004.3"
  required: [ART-PROJECT-001, ART-ARCH-014, ART-EPIC-004, ART-STORY-004.3, ART-EVID-882]
  optional: [ART-DB-019, ART-INTEGRATION-032]
  excluded: [ART-EPIC-001, ART-EPIC-002]
```

The receiving agent resolves only the slices it needs (`artifact-read <id>` = open the
registry, find the location, read exactly that line range). **No agent ever receives the whole
repository or the whole artifact store.** Cheap inventory first; specialists get only relevant
file lists and report references.

## 6. Concurrency rules (all 15 are binding)

1. Agents must not directly concurrently edit canonical artifacts.
2. Prefer creating new artifacts over mutating existing ones (append-oriented bias; parallel
   agents write their own artifacts, a synthesis step produces the canonical one).
3. Canonical artifacts are versioned and immutable once committed.
4. Artifact IDs are stable; file/line locations are references, not identity.
5. Concurrent edits use optimistic version checking: read `v7`, submit with
   `expected_version: 7`; on conflict → reload, compare, rebase/merge, retry.
6. Critical state transitions (milestone/wave transitions, sequence allocation, artifact
   compaction, canonical plan generation) use exclusive locks.
7. Locks are leases with timeouts; a crashed agent's lease expires and the lock releases.
8. **Never hold a lock while invoking an LLM.**
9. Multiple locks are acquired in canonical resource-ID order (deadlock prevention).
10. Sequence/ID allocation is centralized in the registry.
11. Milestone and wave transitions are transactional: `OPEN → VALIDATING → PASS|FAIL → CLOSED`;
    only CLOSED activates the next wave.
12. Canonical writes are atomic: temp file → fsync → rename → registry update.
13. Every artifact retains provenance (producer, workflow, inputs, hash, timestamps).
14. Agents return references, not contents, unless the requester explicitly asks for content.
15. The orchestrator context holds only compact manifests and gate results.

Lock hierarchy (acquire at the lowest sufficient level; section locks allow independent
sections of one file to proceed concurrently):

```
Program → Wave → Epic → Story → Task → Artifact → Section
```

Lock files live under `{bmf_output_folder}/registry/locks/` as
`<resource-id>.lock` containing `{owner, acquired_at, expires_at}`.

## 7. Token frugality (why this protocol exists)

BMad workflows are context-hungry by reputation; BMF is designed to be frugal:

- references instead of content; manifests instead of dumps; lazy slice reads;
- deterministic tools produce facts (inventory, parsing, graphs, schedules, validation) so
  LLM context is spent only on meaning;
- structured findings blocks instead of prose reports;
- fresh bounded contexts per phase; artifacts make every phase resumable so nothing is
  re-derived.

When in doubt: persist it, reference it, and let the next agent pull only the slice it needs.
