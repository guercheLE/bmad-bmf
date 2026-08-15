# BMF Delegation

How the orchestrator hands work to phase skills, and how phase skills are expected to hand work
to their own specialists, without violating `./shared/guardrails.md` §5 (delegation discipline)
or `./shared/artifact-protocol.md` concurrency rule 15 (orchestrator holds only compact
manifests). This file governs the orchestrator's own delegation; each phase skill's
`references/` owns the deeper fan-out within its phase (e.g. `bmf-recon`'s 8 analyst briefs).

## 1. Hierarchical delegation — the only shape allowed

```
bmf-orchestrator
  └─ delegates to ONE phase skill for the current state (state-machine.md §2)
       └─ that phase skill may delegate further to ITS OWN authorized specialists
            └─ a specialist must NEVER delegate onward (no recursive spawning)
```

- The orchestrator's authorized-subagent list is exactly the 12 phase skills in
  `module-help.csv` (`bmf-recon`, `bmf-characterize`, `bmf-strategy`, `bmf-architect`,
  `bmf-plan`, `bmf-dependencies`, `bmf-schedule`, `bmf-readiness`, `bmf-implement`,
  `bmf-validate`, `bmf-cutover`, `bmf-retire`) plus `bmf-pack-dotnet` as a load-only helper
  (technology-pack guidance, never a state owner). The orchestrator never delegates to a
  specialist inside a phase skill directly — that would bypass the phase skill's own gate
  evaluation and context assembly.
- A phase skill may delegate only to the specialists its own `references/` explicitly names
  (e.g. `bmf-recon`'s architecture/entry-points/data-access/integrations/background-workloads/
  tests/config-secrets/dependency-graph analysts). If a phase skill's reference file does not
  name a specialist, that specialist does not exist for delegation purposes.
- **No recursive spawning**: a specialist a phase skill delegates to must not itself delegate to
  another agent. If a task genuinely needs further decomposition, the phase skill decomposes it
  before delegating (multiple sibling delegations), not by letting one delegate spawn another.

## 2. Per-phase authorized subagent (orchestrator → phase skill mapping)

| State(s) | Authorized subagent | Delegation shape |
| --- | --- | --- |
| DISCOVER, ANALYZE | `bmf-recon` | one call; fans out internally to its analyst briefs (PARALLEL_SAFE — see §3) |
| CHARACTERIZE | `bmf-characterize` | one call |
| STRATEGIZE, BOUNDARIES | `bmf-strategy` | two separate calls (§ state-machine.md 2.4, 2.6) — never merge into one delegation even though it is the same skill, since BOUNDARIES needs ARCHITECT's output |
| ARCHITECT | `bmf-architect` | one call |
| PLAN | `bmf-plan` | one call; may fan out per-capability internally (CONDITIONAL — see §3) |
| DEPENDENCIES | `bmf-dependencies` | one call (deterministic graph build + validation) |
| SCHEDULE | `bmf-schedule` | one call; delegates internally to `tools/bmf-schedule.mjs` (a script, not an agent — scripts are not subject to the no-recursive-spawning rule) |
| READINESS, WAVE_READY | `bmf-readiness` | one call per invocation (program-scoped once, then once per wave) |
| IMPLEMENT | `bmf-implement` | one call per wave; fans out per task internally (PARALLEL_SAFE among independent tasks — see §3) |
| VALIDATE, MILESTONE | `bmf-validate` | one call per wave; validation activities inside it run PARALLEL_SAFE, the milestone decision itself is SEQUENTIAL |
| CUTOVER | `bmf-cutover` | one call per capability |
| RETIREMENT | `bmf-retire` | one call per capability |
| any state, on demand | `bmf-pack-dotnet` | load-only; not a state owner, provides pack intelligence to whichever phase skill requests it |

## 3. PARALLEL_SAFE / SEQUENTIAL / CONDITIONAL classification

Classify every fan-out before delegating, at both the orchestrator level and (by convention) inside
each phase skill:

- **PARALLEL_SAFE**: sibling units with no data dependency between them and no shared-artifact
  write. Examples: `bmf-recon`'s analysts (each writes its own evidence artifacts — append-oriented
  bias, `./shared/artifact-protocol.md` concurrency rule 2); independent epics within a wave;
  independent tasks within an epic; VALIDATE's differential/integration/reconciliation/rollback/
  observability/perf/security checks. Dispatch together; synthesis waits for all to return.
- **SEQUENTIAL**: a unit's input is another unit's output. Examples: BOUNDARIES after ARCHITECT;
  SCHEDULE after DEPENDENCY; MILESTONE's decision after VALIDATION's checks all resolve; any
  state after its entry gate. Never start a SEQUENTIAL unit speculatively before its predecessor's
  gate result is known.
- **CONDITIONAL**: parallel-safe in principle but gated by a runtime condition. Examples: a
  capability's CUTOVER (safe to start as soon as its wave's MILESTONE is `CLOSED`, but not before
  — condition, not a data dependency); `bmf-plan`'s per-capability epic decomposition (parallel
  across capabilities only if they don't share an undecided `DEC-*` that would force rework);
  RECOVERY's `spike` action (parallel to other work only if the blocked dependents are excluded
  from concurrent scheduling).

When in doubt, default to SEQUENTIAL — an unnecessary sequential step costs latency; a wrongly
parallelized one costs a concurrent-write conflict or a gate evaluated on incomplete input.

## 4. Context manifest construction recipe

Every delegation — orchestrator → phase skill, and phase skill → specialist — passes the
manifest shape from `./shared/artifact-protocol.md` §5. Build it with this recipe:

1. **State the purpose in one line.** What this delegation must produce (an artifact type + gate,
   or a specialist's findings block). E.g. `"Evaluate ARCHITECTURE gate inputs for target options"`.
2. **List `required`**: the minimum artifact IDs the delegate cannot proceed without. Pull these
   from `state-machine.md`'s "In" list for the state — never more. For a specialist inside a
   phase skill, `required` is a subset of what the phase skill itself received, scoped to that
   specialist's slice (e.g. the data-access analyst gets DB-related evidence refs, not the whole
   recon evidence set).
3. **List `optional`**: artifacts that improve quality but whose absence should not block (e.g.
   prior wave's retrospective notes for a later wave's IMPLEMENT).
4. **List `excluded`**: artifacts explicitly out of scope — most usefully, other capabilities'
   epics during a single-capability CUTOVER/RETIREMENT, or other waves' backlog items during a
   single wave's IMPLEMENT. Excluding is as important as including: it is what keeps a delegate
   from reading the whole backlog when it needs one wave's slice.
5. **Resolve nothing eagerly.** Pass IDs; the delegate calls `artifact-read <id>` itself, lazily,
   only for the slice it actually uses (`./shared/artifact-protocol.md` §5).
6. **Never pass a full repository listing or the whole registry.** If a phase skill needs "all
   files under X", it requests the cheap inventory artifact (`.model/system.json` slice), not a
   live filesystem walk handed to the delegate as context.

## 5. Return contract (every delegation, no exceptions)

Every delegate — phase skill back to orchestrator, specialist back to phase skill — returns the
structured block from `./shared/artifact-protocol.md` §4 (`SUMMARY/FACTS/EVIDENCE/RISKS/
RECOMMENDATIONS/OPEN QUESTIONS/ARTIFACTS/GATE`), never raw content, never a reasoning transcript.
The orchestrator's own context therefore only ever holds: the current manifest, the current
state's compact findings block, and the gate result — never accumulated phase history in full
(concurrency rule 15).

## 6. Context budget guidance

Token frugality is binding (DESIGN-BRIEF §8, `./shared/guardrails.md` §6), not aspirational:

- **Orchestrator loop turn**: manifest (~1 artifact) + one phase skill's returned findings block
  (~≤40 lines per the protocol's "≤5 lines SUMMARY" plus reference lists) + the gate JSON. No
  phase's canonical artifact content should ever be read in full by the orchestrator — it reads
  registry entries and findings blocks, and resolves a specific line range only when a gate
  checklist item requires direct inspection (rare: e.g. verifying a redaction).
- **Phase skill turn**: its own state's `required` manifest artifacts, resolved lazily
  slice-by-slice; PARALLEL_SAFE fan-outs each get their own scoped manifest, not a shared dump.
- **Large outputs**: if a phase skill's own output would exceed ~200 lines, persist it under the
  output tree and return the reference only (`./shared/guardrails.md` §6) — this applies equally
  to specialist-to-phase-skill returns.
- **Re-derivation is the failure mode to avoid**: because every phase is resumable from
  `manifest.json` + the artifact registry, a RECOVERY `retry`/`delegate` action re-runs only the
  narrow failing unit — never re-reads or re-derives artifacts already committed at
  `VALIDATED`/`APPROVED` status.
