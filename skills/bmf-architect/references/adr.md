# ADRs & the Decision Register Workflow

Two related but distinct instruments. Keep them distinct:

- **ADR** — records an architectural choice **BMF is authorized to make** (patterns, adapter
  shapes, topology), with rationale, for future auditability. Owned by BMF.
- **Decision Register entry (`DEC-...`)** — records a choice **BMF must not make**
  (`guardrails.md` §3). Owned by a human (or, for `ARCHITECTURAL_DECISION_REQUIRED`, by an
  explicit sign-off step the orchestrator records). BMF supplies options + a labeled
  recommendation only.

A resolved `DEC-...` often produces a companion ADR once decided, capturing *why* that option was
chosen for readers who arrive later — but the ADR is written after `decided_option` is set, never
before.

## 1. ADR format

One Markdown file per ADR under `artifacts/architecture/adr-<seq>-<slug>.md`, registered as
artifact type `architecture-decision`
(`{project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/artifact-ref.schema.json`). Fields:

```markdown
# ADR-014: <short title, decision phrased as a statement>

Status: Proposed | Accepted | Superseded by ADR-0xx
Date: <ISO-8601>
Decision Register: DEC-WORKER-nightly-settlement (omit if BMF-owned, no human decision involved)

## Context
<What forces this decision — evidence, constraints, the boundary or capability involved.
Cite EVID-... / ART-... refs, never a bare assertion.>

## Decision
<The one sentence stating what was decided and for what scope. Scope matters — an ADR about
one capability's adapter shape is not a program-wide mandate unless stated as one.>

## Consequences
<What becomes easier, what becomes harder, what future work this creates or forecloses.>

## Alternatives considered
<Options that were evaluated and rejected, with the one-line reason each lost — mirrors the
options.md entry when this ADR closes a Decision Register item.>

## Evidence
<EVID-..., ART-... refs that ground Context and Decision.>
```

Mirror a one-line index (id, title, status) into `03-target/architecture.md` under an "ADR
Index" section — the index links by artifact ID, it does not restate content.

## 2. When an ADR is required

Write one when the choice is:

- **Architecturally significant** — affects a strangler boundary's adapter shape, a
  cross-capability pattern (e.g. outbox pattern for dual-write safety, anti-corruption layer
  shape, idempotency/job-claim mechanism), or the VSA-inside-Clean-Architecture slice boundary
  for a specific capability.
- **Costly to reverse** — once built, changing it means redoing shipped stories.
- **Cross-wave or cross-capability** — more than one epic depends on the same structural choice.
- **The closing act of a `DEC-...` entry** — every Decision Register entry that reaches
  `DECIDED` and carries architectural weight gets a companion ADR (set `adr:` on the `DEC-...`
  file to the new ADR id).

Skip an ADR for reversible, single-story implementation detail — that belongs in the story file,
not the architecture record.

## 3. Decision Register workflow

```
options.md synthesis
  → compose DEC-xxx per
    {project-root}/_bmad/bmf/bmf-orchestrator/references/schemas/decision.schema.json
    (options[], recommendation, why, impact)
  → status: HUMAN_DECISION_REQUIRED | ARCHITECTURAL_DECISION_REQUIRED | BUSINESS_DECISION_REQUIRED
  → write decisions/DEC-xxx.md, register as artifact type "decision"
  → blocks: populated by bmf-dependencies once dependent backlog items are known — this skill
            may leave it empty or note the capability/epic it will constrain
  → orchestrator surfaces *_DECISION_REQUIRED entries to the human (or records an explicit
    architectural sign-off) — bmf-architect never assumes an answer or times out into one
  → on resolution: status → DECIDED, decided_option set, decided_at stamped, owner recorded,
    adr: <id> set if a companion ADR was written
  → 03-target/selected-decisions.md updated (append/replace that entry's row)
  → bmf-dependencies unblocks any backlog item listed in blocks
```

Status choice:

| Status | Use when |
| --- | --- |
| `HUMAN_DECISION_REQUIRED` | Frontend framework, database engine, business-semantics change (async-vs-sync, retry/at-least-once semantics, transaction scope) — always human, never delegable to BMF sign-off. |
| `ARCHITECTURAL_DECISION_REQUIRED` | A technical tradeoff among mechanisms with no business-semantics impact (e.g. Quartz.NET vs Hangfire for a housekeeping job) — BMF recommends strongly; a human or designated architecture owner still signs off before it's `DECIDED`. |
| `BUSINESS_DECISION_REQUIRED` | The choice changes observable business behavior or risk posture (e.g. at-most-once vs at-least-once delivery for a payment workload) — routes to a business owner, not just an architect. |

Planning is not blocked wholesale by open decisions: `bmf-plan`/`bmf-dependencies` may proceed
wherever the backlog does not depend on the undecided item; where it does, the `DEC-...` id
blocks that dependent in the DAG until `DECIDED` (`guardrails.md` §3, `epistemics.md` §4).

## 4. Gate interaction

`references/transitional.md` writes the ARCHITECTURE gate after this step. Carry forward into
that gate: every `DEC-...` id produced here and its current status, and every ADR id produced.
An open `*_DECISION_REQUIRED` entry is a `warning` on the gate, not automatically a
`blocking_finding` — it only blocks the gate if the target/transitional architecture itself
cannot be described without it (e.g. no coexistence topology is possible until the frontend
boundary is picked). Judge that case by case and say which it is.
