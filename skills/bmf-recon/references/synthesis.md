# Phase C — Synthesis & RECON Gate

Runs after all applicable Phase B analysts have returned their structured findings blocks
(artifact-protocol.md §4). Synthesis is `SEQUENTIAL` (guardrails.md §5) — it waits for every
input and produces the one canonical system model; analysts never write it directly (concurrency
rule 2: prefer new artifacts over shared mutation, one synthesis step reconciles them).

## 1. Merge into the canonical system model

Read each analyst's returned `ARTIFACTS`/`EVIDENCE` refs (references only, per §4 — do not
re-request content that was already summarized in the findings block unless a conflict needs
the source line). Produce/update, per output-tree.md:

- `01-current-state/system-overview.md` — human-readable narrative: solution topology, runtime
  posture, entry-point inventory (WebForms pages, services, WCF/ASMX endpoints), integration
  list, test-gap summary, secret-location summary (types only, never values).
- `01-current-state/architecture.md` — current-state architecture description (as observed, not
  proposed — bmf-architect owns proposals).
- `01-current-state/` inventory JSON: projects/frameworks/packages/entrypoints, sourced directly
  from `repository-map.json` plus specialist refinements.
- `.model/system.json` — machine-readable mirror consumed by later deterministic tooling
  (dependency modeling, scheduler). Keep it in lockstep with the human-readable files.

Every claim in these files carries its `EVID-*`/analyst-artifact provenance (epistemics.md §3) —
synthesis does not add new unevidenced claims.

## 2. Reconcile conflicts

If two analysts disagree on a fact (e.g. dotnet.md and webforms.md imply different target
frameworks for the same project), do not average or guess: re-open the two cited evidence
sources, determine which is correct (or whether both are true for different projects), and
record the resolution with its own evidence ref. Never silently drop a contradiction.

## 3. Register Unknowns

Anything Phase B could not determine with `high`/`medium` confidence becomes
`UNKNOWN-<seq>` under `unknowns/` (epistemics.md §4) — e.g. an ambiguous workload classification
from windows-service.md, an integration whose counterpart system couldn't be identified. Do not
convert these into assumed facts; a high-impact Unknown will block dependents once the backlog
exists (bmf-plan's job to create the Spike — recon only flags it here).

## 4. Verify the read-only guarantee

Re-run the `git status --porcelain` check captured in SKILL.md step 3. Any tracked-file diff
against the pre-Phase-A snapshot is a guardrail violation (guardrails.md §1) — this alone forces
gate `status: FAIL`, reported to the user before anything else in this section.

## 5. Evaluate the RECON gate

Produce one gate artifact conforming to `gate.schema.json`
(`{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/gate.schema.json`), written to
`{bmf_output_folder}/gates/RECON-<seq>.json` (new file per evaluation — append-oriented bias,
concurrency rule 2):

```json
{
  "id": "RECON-GATE-01",
  "gate": "RECON",
  "phase": "DISCOVER",
  "status": "PASS",
  "findings": ["..."],
  "blocking_findings": [],
  "warnings": ["..."],
  "evidence": ["EVID-..."],
  "approved_artifacts": ["ART-SYSTEM-..."],
  "evaluated_at": "<ISO-8601>"
}
```

**Status rules:**
- `FAIL` — read-only guarantee violated, or Phase A inventory is incomplete/unreadable, or a
  `required` analyst (repository, dotnet, test, config-security always run) produced no findings.
- `CONCERNS` — everything ran, but one or more `UNKNOWN-*` with `severity: high` remain, or a
  secret was found hardcoded in VCS (config-security.md). Proceeding requires
  `concerns_acknowledged_by` recorded on the gate artifact (guardrails.md §8) — surface this to
  the user/orchestrator rather than silently downgrading to PASS.
- `PASS` — inventory + all applicable specialists complete, no unresolved contradictions, no
  unacknowledged high-severity Unknowns, read-only guarantee holds.

## 6. Update manifest and return

Update `{bmf_output_folder}/manifest.json` (atomic write: temp file → fsync → rename,
concurrency rule 12) with the completed step and gate result. Return the artifact-protocol.md §4
block to the caller (bmf-orchestrator or the user if run standalone), ending with:

```
GATE: RECON <PASS|CONCERNS|FAIL>
```
