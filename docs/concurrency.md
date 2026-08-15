# Concurrency Model

BMF orchestrates multiple agents against a shared artifact store. This document expands the
15 binding rules from
[artifact-protocol.md §6](../skills/bmf-orchestrator/references/shared/artifact-protocol.md#6-concurrency-rules-all-15-are-binding)
with rationale, failure stories, and exact mechanics: lock hierarchy, lease file format,
optimistic-conflict resolution, sequence allocation, the milestone transaction, atomic writes,
and working-vs-canonical artifact versioning. It does not restate the rule list, the registry
entry shape, or the reference syntax — see artifact-protocol.md for those.

## 1. Why this exists

Parallel agents are the point of BMF (independent recon analysts, independent epics within a
wave, independent tasks within an epic) but the artifact store is single-writer per resource.
Every rule below lets agents work in parallel on genuinely independent things while keeping
shared, ordered, or irreversible operations safe. The failure mode this model prevents is not
"an agent crashes" — it's "two agents each believe they hold the truth and both write."

## 2. The 15 rules, expanded

**1. No direct concurrent edits to canonical artifacts.** A canonical artifact is what
downstream agents cite by ID; two writers interleaving leave it momentarily neither version.
*Failure story*: a recon analyst and a synthesis step both append to `artifacts/recon.md` at
once — the file corrupts mid-write and every artifact ID allocated against it now points at
the wrong line range.

**2. Prefer creating new artifacts over mutating existing ones.** Append-oriented writes need
no coordination between writers; only the synthesis step that later merges them needs a lock,
briefly. *Failure story*: three specialist analysts told to "update the system overview" in
place — whichever finishes last silently discards the other two's findings, instead of each
writing its own artifact for one synthesizer to merge.

**3. Canonical artifacts are versioned and immutable once committed.** Downstream references
(`inputs: [ART-ARCH-0042]`) must resolve to the same content forever, or the provenance chain
(epistemics.md §3) is unverifiable later. *Failure story*: an architecture decision edited in
place after three epics already cite it — their rationale no longer matches what the artifact
says, with no audit trail explaining why.

**4. Artifact IDs are stable; file/line locations are references, not identity.** Files get
reflowed, split, and compacted; an ID must keep meaning "this artifact" through all of that.
*Failure story*: a compaction job merges small artifact files into larger ones — any reference
that encoded `file:line` as identity, instead of resolving through the registry, now points at
unrelated content.

**5. Concurrent edits use optimistic version checking** (§4). Locking every read-modify-write
would serialize nearly everything; most edits don't collide, so pay the cost only when they do.

**6. Critical state transitions use exclusive locks.** Milestones, wave transitions, sequence
allocation, and compaction are operations where "two agents each think they went first" is not
recoverable by retry-and-rebase — the outcome must be decided exactly once.

**7. Locks use leases and timeouts; agent failure auto-releases via lease expiry** (§3). An
agent can crash mid-critical-section; a lock with no expiry turns one dead agent into a
permanently stuck program.

**8. Never hold a lock while invoking an LLM.** LLM calls are the highest-latency, least
predictable operation in the system; a lock held across one blocks every other agent needing
that resource for the call's entire duration. Pattern: acquire → read minimal state → release
→ think/call LLM → acquire → re-validate assumptions still hold → write → release.

**9. Lock acquisition follows deterministic canonical resource-ID ordering.** Classic deadlock
prevention: if every agent needing locks on `EPIC-004` and `EPIC-005` acquires them in ID
order, no two agents can hold one and wait on the other. Resource IDs sort lexically; locks are
always acquired in ascending order.

**10. Sequence/ID allocation is centralized** (§5). If two agents each locally compute
`EPIC-007`, the collision is silent until someone resolves the ID and gets the wrong artifact.

**11. Milestone and wave transitions are transactional state-machine operations** (§6). "The
wave is done" is a program-level fact multiple downstream agents act on; it must be decided
exactly once — partially-decided is worse than not-yet-decided.

**12. Canonical artifact writes are atomic** (§7). A reader must never observe a half-written
file; a crash mid-write must never corrupt the previous good version.

**13. Every artifact retains provenance.** Migration decisions must be reconstructable months
later without re-deriving them; provenance is what makes SUPERSEDED versions useful history,
not dead weight. Enforced by the registry entry shape (`producer`, `inputs`, `created_at`) in
artifact-protocol.md §2.

**14. Agents return references, not contents, unless explicitly requested.** Token frugality
(DESIGN-BRIEF.md §8) — the orchestrator's context must not become a transcript of every
artifact every agent touched. This is what makes rule 15 possible.

**15. The orchestrator maintains only compact context manifests.** The orchestrator is the one
long-lived process across an entire program; accumulating content instead of references would
blow its context window before a large program finishes. Content loads lazily only in the
short-lived agent that needs it (artifact-protocol.md §5).

## 3. Lock hierarchy and lease file format

Locks are acquired at the **lowest sufficient level** so independent work never blocks on a
shared ancestor unnecessarily:

```
Program → Wave → Epic → Story → Task → Artifact → Section
```

A task editing `TASK-004.002.001` locks only that task, not its parent epic or the whole wave.
A synthesis step editing two named sections of one large artifact file locks only those
sections, so an unrelated writer touching a third section proceeds without waiting. A lock does
**not** implicitly lock its descendants — a wave-level lock (held only during a milestone
transaction, §6) blocks other wave-level operations, not the epic-level work inside
already-running tasks, which hold their own locks.

Lease files live under `{bmf_output_folder}/registry/locks/` as `<resource-id>.lock`:

```json
{
  "owner": "migration-dev:TASK-004.002.001:run-8f2a1c",
  "acquired_at": "2026-08-15T14:03:11Z",
  "expires_at": "2026-08-15T14:08:11Z",
  "resource": "TASK-004.002.001"
}
```

- **Acquire**: create the lock file with `O_EXCL` (fails if it exists) — the atomic
  test-and-set. If creation fails, read the existing file; if `expires_at` is past, the lease
  is stale and any agent may reclaim it (delete + recreate, still `O_EXCL`). If not expired,
  back off and retry, or fail with `CONFLICT` once the caller's own timeout elapses.
- **Renew**: for a critical section expected to outlast one lease window, the owner rewrites
  `expires_at` forward before it lapses (no LLM call in between — rule 8).
- **Release**: delete the lock file, after checking `owner` still matches (a release after
  expiry is a no-op if another agent already reclaimed it).
- Default lease window is short (minutes, not hours) because rule 8 guarantees nothing
  lock-holding ever waits on an LLM — the only work done under lock is read-validate-write.

## 4. Optimistic-conflict resolution walkthrough

Most artifact edits (a specialist appending findings, a planner updating story status) use
optimistic versioning, not locks — collisions are rare and locking every edit would serialize
work that almost never actually conflicts.

1. Agent A reads `ART-STORY-004.3` at `version: 7` from the registry.
2. Agent A computes its edit (e.g., marks a task complete) against that content.
3. Agent A submits the write with `expected_version: 7`.
4. Registry checks the current stored version:
   - **Match (still 7)**: write proceeds — bump to `version: 8`, update `hash`, update the
     registry index, following the atomic-write recipe (§7).
   - **Mismatch (already 8, written by Agent B meanwhile)**: registry returns
     `CONFLICT { current_version: 8 }`. Agent A does not overwrite blindly:
     a. **Reload** `version: 8`, diff it against its own version-7 basis.
     b. **Compare**: if B's change and A's change touch disjoint fields (B updated `status`, A
        updated `acceptance_criteria`), A **rebases** — reapplies its edit on `version: 8` and
        resubmits with `expected_version: 8`.
     c. If the changes overlap (both changed `status`), A cannot silently merge: it re-derives
        its edit from the new content if the edit is still valid, or escalates to the
        orchestrator for RECOVERY if the edits are semantically incompatible.
5. Retry has a bounded attempt count; repeated conflicts on the same artifact are a modeling
   smell — the artifact should have used rule 2 (new artifact + synthesis) instead of in-place
   edits.

Failure story this prevents: two epic-planning agents both append to `EPIC-004`'s `story_ids`
without version checks — the second, working from a stale read, overwrites the first's
addition because it never knew the array had changed. With `expected_version`, the second
write is rejected and the agent rebases instead of clobbering.

## 5. Sequence allocation

ID allocation is centralized in `{bmf_output_folder}/registry/sequences.json`, one counter per
family (`ART-RECON-*`, `EPIC-*`, `TASK-*.*.*`, `EVID-*`, `UNKNOWN-*`, `DEC-*`, …). Agents never
mint IDs themselves.

- **Propose**: an agent needing a new artifact asks the registry to allocate the next sequence
  for a family: `registry.allocate("ART-ARCH")` → the registry increments the counter under an
  exclusive lock scoped to that family's sequence key (a lock-hierarchy leaf, not the whole
  registry), returning `ART-ARCH-0043` only once the new counter value is atomically persisted
  (§7).
- **Assign**: for hierarchical IDs where numbering carries meaning (`TASK-004.002.004` — epic
  004, story 002, task 004), the planner assigns the position; the registry still allocates the
  leaf sequence so two planners can't hand out the same task ID twice.
- **Immutability**: once an ID is committed, it and its wave/epic/task numbering never change,
  even after supersession — renumbering would break every existing reference (rule 4).
- Allocation carries no LLM call (rule 8), so the lock is held only for the
  increment-and-persist — cheap even under load.

Failure story this prevents: two parallel recon analysts each locally compute "next EVID is
00128" from the last line of an evidence log and both write `EVID-00128` for different
findings. Centralized allocation makes the race structurally impossible: the counter increment
and the ID handout are one atomic operation.

## 6. Milestone transaction

A milestone is the wave barrier (DESIGN-BRIEF.md §5, `milestone.schema.json`). Validation
activities inside the wave run in parallel; the milestone **decision** does not.

```
OPEN → VALIDATING → PASS | FAIL → CLOSED
```

- **OPEN**: milestone artifact exists (`M<n>` for wave `W<n>`), `required_checks` populated from
  the wave's exit criteria (e.g. `automated-tests-passing`, `characterization-differential-passing`,
  `rollback-procedure-validated`). No check has run.
- **VALIDATING**: entered under an exclusive lock on the milestone resource, so only one
  orchestrator instance runs the decision at a time. Independent checks (differential tests,
  integration tests, security scan) then run in parallel, writing `check_results` entries
  append-only (rule 2) so checkers never contend on the same field.
- **PASS**: every required check resolved `pass`; recorded with `decided_at` and, when
  `bmf_wave_milestones: mandatory` (DESIGN-BRIEF.md §14) requires sign-off, `decided_by`.
- **FAIL**: any check resolved `fail` or errored; the record captures which and why (evidence
  refs), then routes to RECOVERY (DESIGN-BRIEF.md §4) — retry, delegate elsewhere, spike,
  revise, or escalate. FAIL never rewrites the record; a new attempt reopens a fresh cycle and
  the failed one stays as history (rule 3).
- **CLOSED**: only reachable from `PASS`; only CLOSED activates the next wave
  (`finish(Wave N milestone) ≤ start(Wave N+1)`, DESIGN-BRIEF.md §7). The wave-level lock
  gating next-wave activation releases only after CLOSED is durably written (§7) — no reader
  observes a torn state.

**Recovery/retry case**: `M3` enters `VALIDATING`; `characterization-differential-passing`
fails because a fixture wasn't refreshed → `FAIL`. RECOVERY fixes the fixture and retries only
that check — the others' `pass` entries are already recorded — then re-enters
`VALIDATING → PASS → CLOSED` as a fresh cycle. It never patches a stale `FAIL` straight to
`CLOSED`; the whole transition is re-validated, so a half-fixed milestone can never silently
open the next wave.

**Concurrent-attempt case**: a stuck orchestrator instance and a resumed one both try to open
`M3`. The exclusive lock means the second `OPEN → VALIDATING` attempt gets `CONFLICT` (or
blocks until the first's lease expires if it crashed, §3) — never two simultaneous validation
runs deciding independently.

## 7. Atomic write recipe

Every canonical write — artifact content, registry index, sequence counters, milestone state,
`manifest.json` — follows the same recipe so a reader never observes a partial write and a
crash mid-write never corrupts the previous good version:

1. **Write to a temp file** beside the target (`registry/index.json.tmp-<pid>`) — same
   filesystem/volume so the rename in step 3 is guaranteed atomic.
2. **fsync** the temp file before proceeding — without this a crash right after rename can
   still leave the renamed file's data unflushed.
3. **Rename** the temp file over the target path (`rename()` is atomic on POSIX: a concurrent
   reader sees either the fully-old or fully-new file, never a mix).
4. **Update the registry** (version bump, hash, status) as a separate atomic write using the
   same three steps. If the process crashes between step 3 (artifact renamed) and this step
   (registry updated), content is correct but the registry hasn't caught up — on next read,
   detect the mismatch (content hash on disk vs. registry's stored hash) and either replay the
   registry update or discard the orphaned content as uncommitted; it is never authoritative
   until the registry says so.

The registry entry, not the file's existence, is the commit point.

## 8. Working-vs-canonical checkout/commit flow

Agents don't edit canonical artifacts directly (rule 1); they work against a checked-out copy
and commit through the registry, git-style:

1. **Checkout**: agent resolves `ART-STORY-004.3` (optionally `:v7`), receiving the content
   slice plus `expected_version: 7`. This is a read, not a lock — no lease is taken.
2. **Working edit**: the agent modifies its local copy freely; not visible to other agents,
   not canonical.
3. **Commit**: the agent submits the edited content with `expected_version: 7`.
   - Append-oriented families (rule 2, the common case): commit instead creates a **new
     artifact** with `inputs` pointing at what it was derived from; a synthesis step later
     merges candidates into one canonical version, itself following this same flow one level up.
   - Genuine in-place updates (e.g. story status): commit is the optimistic-version write from
     §4 — match → atomic write (§7) + registry bump to `version: 8`, status transitions per
     artifact-protocol.md §2 (`DRAFT → REVIEW → VALIDATED → APPROVED → SUPERSEDED`); mismatch →
     `CONFLICT`, back to step 1.
4. **Immutability after commit**: once `version: 8` is committed it is never rewritten. A later
   correction produces `version: 9` (same lineage) or, for a deliberate replacement, a new ID
   with `supersedes: [ART-STORY-004.3]`. Old versions are retained, not garbage-collected —
   history must survive as decisions evolve (artifact-protocol.md §2).

This is why the model tolerates high parallelism: checkout is unlocked and cheap (many agents
read `v7` simultaneously), the working copy is agent-local so edits never collide before
commit, and only the commit needs the narrow optimistic check (or, for rule 6's critical
transitions, the exclusive lock from §3).

## 9. Cross-references

- Rule list, registry entry shape, reference syntax, context manifests: artifact-protocol.md.
- Epistemic labels feeding `check_results` evidence and gate findings: epistemics.md.
- Gate integrity (no phase transition without its gate artifact), read-only guardrails: guardrails.md.
- Directory layout for `registry/`, `registry/locks/`, `.model/`: output-tree.md.
