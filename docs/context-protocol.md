# BMF Context Reference Protocol

This document operationalizes
[artifact-protocol.md §4-§7](../skills/bmf-orchestrator/references/shared/artifact-protocol.md)
(returning results, context manifests, concurrency, frugality) into concrete construction rules,
resolution mechanics, budgets, and testable requirements. It does not restate the schema or the
findings-block format — see that file for the authoritative shapes. Scope: how any BMF
delegation (orchestrator → phase skill → specialist agent, or phase skill → sub-specialist)
passes context and gets results back, for every phase in the
[state machine](DESIGN-BRIEF.md#4-lifecycle-state-machine).

## 1. Manifest construction

**Who builds it:** the *delegator*, never the receiver. In practice this is the orchestrator
(`bmf-orchestrator`) or the phase skill acting on its behalf (e.g. `bmf-recon` building a
manifest for a reconnaissance analyst it spawns). A receiver never expands its own manifest —
if it needs something not listed, that is an OPEN QUESTION in its return, not a self-service
registry scan.

**Selection rule for each bucket:**

| Bucket | Contains | Selection test |
| --- | --- | --- |
| `required` | Artifacts the receiver cannot do the task without | "Would the task produce a wrong or unfounded result if this were missing?" |
| `optional` | Artifacts that may sharpen the result but aren't load-bearing | "Might this change the answer, without being necessary to attempt it?" |
| `excluded` | Artifacts that look relevant (same capability, same file, linked via `inputs`) but are deliberately out of scope | "Would including this widen the task beyond its stated purpose?" |

`excluded` is not decoration — it documents a scoping decision so a reviewer (or a later
frugality audit, §6) can see the delegator considered and rejected a ref, rather than simply
forgetting it. A manifest with an empty `excluded` list for a non-trivial task is a smell, not a
virtue.

**Inputs to construction**, in order:

1. The task's stated `purpose` (one line — what decision or artifact this delegation produces).
2. The prior gate's `approved_artifacts` (§16 of
   [MODULE-SPECIFICATION.md](MODULE-SPECIFICATION.md#16-gate-model)) — only artifacts already
   validated enter `required` by default.
3. The receiver's role (§4) — a recon analyst's manifest is built from cheap static inventory
   output (file lists, `EVID-*` refs), never from other analysts' in-flight findings; an
   architecture agent's manifest draws from capability and boundary artifacts, never raw source.
4. Anything the *same* delegator already excluded on a sibling task stays excluded unless the
   purpose changed — consistency across parallel siblings is checked at synthesis.

A manifest is itself never a canonical artifact — it is inlined in the delegation call, not
registered, and is discarded once the task returns (nothing to version, nothing to lock).

## 2. Lazy resolution

`artifact-read(id)` is exactly two deterministic steps, never a search:

```
1. registry lookup:  index.json[id] → { location: {file, start_line, end_line}, version, status }
2. slice read:       read location.file[start_line:end_line]   (nothing before, nothing after)
```

Resolution mechanics:

- **Resolve on demand, not eagerly.** The receiver does not pre-read every `required` ref at
  task start; it resolves each one at the point its reasoning actually needs that content. A
  task that never needs `ART-EVID-0231` never reads it, even though it was `required`
  (required means "available if needed," not "must be consumed").
- **`optional` resolves only on a proven gap.** If the `required` set is insufficient to reach a
  conclusion, the receiver may resolve one or more `optional` refs — and must say so under
  `OPEN QUESTIONS` in its return, so the delegator can promote it to `required` next time (the
  manifest gets better, not the receiver's judgment call silently repeated every run).
- **`excluded` is never resolved**, even when reachable through another artifact's `inputs`
  provenance chain. If the receiver believes an excluded ref is actually necessary, it stops and
  returns an `OPEN QUESTIONS` entry naming the ref and why — it does not resolve it unilaterally
  and does not route around the exclusion via a raw file read.
- **A versioned ref pins content** (`ART-ARCH-0042:v3`) — the registry resolves that exact
  version even if a newer one now exists; an unversioned ref resolves to the current `APPROVED`
  (or latest committed) version at read time.
- **No agent tool call reads a whole file when a resolved artifact's line range would do.**
  Whole-file or whole-directory reads are reserved for the deterministic inventory tools (§10 of
  the brief), not for agents pulling artifact content.

## 3. Structured findings return block

The block's fields and semantics are defined in
[artifact-protocol.md §4](../skills/bmf-orchestrator/references/shared/artifact-protocol.md#4-returning-results-mandatory-contract);
this section adds the operational rules the schema doesn't state:

- The block is the *entire* return payload. No prose before or after it, no restated artifact
  content inside it — every line is either a fixed-format field or a reference.
- `FACTS` / `EVIDENCE` / `RISKS` / `RECOMMENDATIONS` cite IDs (or, for a one-off risk note too
  small to register, a single terse line) — never re-paraphrase what an artifact already says.
- If the task produced new durable output (an evidence item, a draft artifact, a gate result),
  it is registered first and cited under `ARTIFACTS`; the block never carries the output inline
  as an alternative to registering it.
- `GATE` is present only when the task closes a phase gate; its value is the gate ID plus
  `PASS | CONCERNS | FAIL`, never a narrative justification (the justification lives in the
  registered gate artifact, per `gate.schema.json`).
- A block that fails these constraints (inlined content, missing citations, prose padding) is a
  frugality-validator finding (§6), not a style nit — it defeats the reason references exist.

## 4. Context budgets per agent role

A budget bounds how much a single delegated task may resolve before it must either split into
multiple tasks or persist an intermediate artifact and hand off a reference instead (per
[guardrails.md §6](../skills/bmf-orchestrator/references/shared/guardrails.md#6-tokencontext-frugality-binding-not-aspirational):
"if an output will exceed ~200 lines, persist it as an artifact and return the reference" — the
same ceiling applies to *input* resolution, not just output).

| Role | Typical `required` count | Resolved-lines guideline | Escalation when exceeded |
| --- | --- | --- | --- |
| Orchestrator | 0 (holds only manifests + gate results, never artifact content) | 0 | n/a — orchestrator never resolves artifact bodies itself |
| Recon analyst (per specialist brief) | ≤ 10 file/report refs | ≤ 300 lines total | split by subsystem (e.g. per-project instead of per-solution) |
| Architecture / strategy agent | ≤ 8 upstream artifacts | ≤ 250 lines | persist a synthesis artifact per sub-decision, delegate the next agent against that |
| Planning agent (epic/story/task) | ≤ 6 artifacts (capability + boundary + evidence) | ≤ 200 lines | decompose into more, smaller planning tasks (mirrors the Epic/Story/Task split itself) |
| Dependency / scheduling agent | 0 LLM-resolved content — inputs are `.model/*.json` consumed by `bmf-schedule.mjs`, not read by an LLM | n/a | not applicable; scheduling is deterministic (§7 of the brief) |
| Validation agent | ≤ 5 artifacts under review + the schema/rule set | ≤ 200 lines | validate in batches, one artifact family per task |
| `migration-dev` (implementation) | ≤ 4: the task, its story's acceptance criteria, the relevant migration-slice, the target pattern reference | ≤ 250 lines (excl. source diff) | narrow to one task; never load a whole epic's story set to implement one task |

Budgets are guidelines the delegator applies at manifest-construction time (§1), not a hard
runtime cap enforced mid-task — but a manifest that structurally cannot fit the budget (e.g. 20
`required` refs for a single recon task) is rejected at construction and re-scoped before
delegation.

## 5. Worked delegation example

`bmf-recon` delegates one reconnaissance task to the `dotnet` analyst during RECON.

**1 — Orchestrator/phase skill builds the manifest** (never registered, inlined in the call):

```yaml
context:
  purpose: "Characterize entry points and framework usage in OrderProcessing.csproj"
  required:
    - ART-SYSTEM-001          # inventory: solution/project graph (deterministic tool output)
    - EVID-00042              # target-framework + package list for this project
  optional:
    - EVID-00051              # sibling project's ADO.NET usage, if a shared data-access pattern surfaces
  excluded:
    - ART-RECON-014           # webforms analyst's findings — different subsystem, out of scope here
```

**2 — Analyst resolves lazily.** It reads `ART-SYSTEM-001` and `EVID-00042` (registry lookup →
slice read, §2) as its reasoning needs them; it does not touch `EVID-00051` unless the required
pair leaves a gap, and never touches `ART-RECON-014`.

**3 — Analyst registers new evidence** it derived (not the manifest inputs — new findings):

```yaml
id: EVID-00089
type: source-reference
claim: "OrderProcessingService is a ServiceBase Windows Service, polling every 30s"
confidence: high
source: { file: "Services/OrderProcessingService.cs", lines: "18-64" }
observed: true
```

**4 — Analyst returns the structured block**, citing IDs only:

```
SUMMARY: OrderProcessing is a polling Windows Service on .NET Framework 4.8, ADO.NET direct SQL, no idempotency guard.
FACTS: [EVID-00089, EVID-00090]
EVIDENCE: [EVID-00089, EVID-00090]
RISKS: Duplicate-execution risk on modern port — no job-claim mechanism observed (see guardrails.md §7).
RECOMMENDATIONS: Classify workload SCHEDULED/POLLING; candidate mechanisms in architect phase.
OPEN QUESTIONS / UNKNOWNS: [UNKNOWN-014]
ARTIFACTS: [EVID-00089, EVID-00090]
```

**5 — Orchestrator consumes the block**, never the analyst's underlying reasoning: it registers
`UNKNOWN-014` if not already present, links the cited evidence into the RECON gate's evidence
refs, and moves to the next delegation — the analyst's context is discarded, nothing about *how*
it read the file survives, only the references it produced.

## 6. Frugality rules as testable requirements

Aspirational frugality (§9 of [artifact-protocol.md](../skills/bmf-orchestrator/references/shared/artifact-protocol.md#7-token-frugality-why-this-protocol-exists))
becomes binding only if it is checkable. These are the assertions the frugality validator
(referenced from [MODULE-SPECIFICATION.md §23](MODULE-SPECIFICATION.md#23-validation-model) and
exercised per §32's "no whole-repo reads, no content-dump outputs" consistency check) evaluates:

- **R1 — Manifest completeness.** Every delegation call carries `purpose`, `required`,
  `optional`, `excluded` — a manifest missing any key is a construction defect (§1), not a valid
  delegation.
- **R2 — No whole-repository or whole-artifact-store reads.** Any agent tool call that reads an
  entire file or directory tree, where a resolved artifact's `[start_line,end_line]` would have
  sufficed, fails. Exempted: the deterministic inventory tools (§10 of the brief), which produce
  the facts manifests are built from.
- **R3 — Return-block shape.** Every delegated task's return conforms to §3: fixed fields only,
  references instead of inlined content, `SUMMARY` ≤ 5 lines, no chain-of-thought.
- **R4 — Excluded refs stay excluded.** No artifact listed in a task's `excluded` bucket appears
  in that task's resolved reads or in its returned `ARTIFACTS`/citations.
- **R5 — Budget adherence.** A task's total resolved-lines stays within its role's guideline
  (§4); an overrun without a persisted intermediate artifact + reference hand-off is a
  violation, not an efficient shortcut.
- **R6 — Orchestrator context stays compact.** The orchestrator's own working context holds only
  manifests, gate results, and references (concurrency rule 15) — never artifact bodies; any
  trace of inlined artifact content in orchestrator-level state fails this rule.
- **R7 — No content dumps in output artifacts.** Human-readable reports and phase outputs cite
  and summarize; they do not paste raw source, whole config files, or raw DB rows (differential
  results compare business-level observations only, per
  [DESIGN-BRIEF.md §3](DESIGN-BRIEF.md#3-testing-strategy)).

R1-R4 are checkable from the delegation call and its return alone (no execution trace needed);
R5-R7 require the line-accounting a session harness or replay log already produces for other
purposes (gate/manifest audit trail) — no additional instrumentation is a prerequisite for this
protocol, only for enforcing it automatically.
