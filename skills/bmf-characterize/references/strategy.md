# Characterization Strategy — Target Selection, Classification, Fixtures

Step 1 of `bmf-characterize`. Read-only (`guardrails.md` §1). Output: target register,
classification register, fixture/observation conventions — all under `artifacts/characterization/`
plus `.model/characterization.json`.

## 1. Choose what to characterize — value over coverage %

Coverage percentage is not the goal; characterizing the behavior a migration could actually
break is. Pull candidate behaviors from recon evidence (`ART-RECON-*`, `EVID-*`) grouped into
eight categories:

| Category | What to look for in recon evidence |
| --- | --- |
| Business rules | Conditional logic gating outcomes (eligibility, pricing tiers, approval thresholds) |
| Calculations | Arithmetic with rounding/precision/currency semantics (tax, interest, proration) |
| DB operations | Multi-statement transactions, triggers, computed columns, constraint-dependent flows |
| Integrations | External HTTP/SOAP/queue calls and their error/timeout handling |
| Auth behavior | Authentication/authorization decisions, session/claims handling, impersonation |
| Workflows | Multi-step business processes with state transitions |
| Jobs | Scheduled/background work and its side effects |
| Error/retry paths | Exception handling, retry/backoff, compensating actions, dead-letter behavior |

**Selection heuristic**: reuse the risk formula from `epistemics.md` §5 — `risk = f(business
criticality, dependency count, external integration count, database coupling, test gap,
concurrency complexity, legacy coupling)`. Rank candidates within each category by this score,
not by how easy they are to test. Select the highest-value targets until marginal value drops
off; explicitly record deferred candidates with rationale (feeds `CONCERNS` on the gate, never
silently dropped). A target with zero existing automated coverage and high business criticality
outranks ten low-risk targets with 100% unit-test coverage already.

Each selected target becomes a `CHAR-TARGET-<seq>` entry:

```yaml
id: CHAR-TARGET-014
category: calculations
description: "Late-fee proration on partial-month cancellations"
evidence: [EVID-00231, EVID-00233]
risk_score: 0.78
selected: true
rationale: "High business criticality (billing), zero existing tests (EVID-00233)"
```

### Delegation

Delegate per-category analysis to `characterization-analyst` subagents, one per category,
`PARALLEL_SAFE` (independent categories don't share state). Context manifest per delegate:

```yaml
context:
  purpose: "Select characterization targets: category=calculations"
  required: [ART-RECON-<system-overview>, EVID-<refs tagged calculations by recon>]
  optional: [ART-RECON-<related-integration-refs>]
  excluded: [ART-RECON-<all other categories>, <raw repository access>]
```

Delegates **never** receive the whole repository or the whole evidence store — only the evidence
slice recon already tagged for their category, plus the file list recon already produced (cheap
inventory first, per `epistemics.md` §6). Each delegate returns the structured findings block
(`artifact-protocol.md` §4) with `ARTIFACTS` = proposed `CHAR-TARGET-*` entries; this skill's
orchestrating step merges and dedupes.

## 2. Behavior classification

Every selected target's *observed* behavior is classified before anyone decides to keep or change
it (`DESIGN-BRIEF.md` §2.6 — "don't blindly preserve bugs"):

| Class | Meaning | Disposition |
| --- | --- | --- |
| **Intentional** | Behavior matches documented/inferable business intent | Preserve — golden master is the contract |
| **Accidental-but-depended-upon** | Not intended, but downstream behavior (data, integrations, users) now relies on it | Preserve *now*; log as future cleanup candidate |
| **Definite bug** | Demonstrably wrong with no dependency relying on the wrong behavior | Candidate for deliberate fix — **not BMF's call** |

Classification is a claim like any other — label it `INFERENCE` with `CONFIDENCE`
(`epistemics.md` §1) unless the repository states intent explicitly (e.g. a code comment or spec
citing the rule), in which case it is `FACT`. A classification without cited evidence is invalid
(`guardrails.md` §4).

**Definite-bug handling is a business-semantics change, which `guardrails.md` §3 forbids BMF
from deciding.** A `definite-bug` classification never auto-selects "fix" — it emits a Decision
Register entry (`decision.schema.json`):

```yaml
id: DEC-CHAR-007
question: "Preserve or fix the off-by-one late-fee proration bug (CHAR-TARGET-014)?"
status: BUSINESS_DECISION_REQUIRED
why: "Business-semantics change; BMF characterizes, humans decide (guardrails.md §3)"
options:
  - name: "Preserve (compatibility)"
    pros: ["No behavior change risk", "No customer-facing surprise"]
    cons: ["Perpetuates known-wrong billing math"]
  - name: "Fix now (documented behavior change)"
    pros: ["Correct billing"]
    cons: ["Customer-visible change", "Needs comms/rollout plan"]
    evidence: [EVID-00231]
blocks: []   # populated once bmf-plan creates the dependent story/task
```

Until decided, the golden master preserves the *current* (buggy) behavior — the differential
harness (`differential.md`) treats a later fix as an approved divergence only once this DEC is
`DECIDED` with `decided_option = "Fix now"`. This is exactly the preserve-now /
deliberate-change-register split `DESIGN-BRIEF.md` §2.6 requires.

The classification register (`artifacts/characterization/classification-register.md`) records
one row per `CHAR-TARGET-*`: id, class, evidence, confidence, disposition, `DEC-*` ref if
definite-bug.

## 3. Golden-master fixture layout

Canonical layout, one directory per capability, versioned in git in the **target repository's**
test project (not `.migration/` — fixtures are test assets consumed by the modern test suite):

```
fixtures/<capability>/{input.json, database.sql, expected.json}
```

Capability directory names don't exist yet at CHARACTERIZE time (`bmf-strategy` maps capabilities
next in the lifecycle) — this step specifies the *convention*, not the populated directories.
When a capability needs more than one scenario (happy path, edge case, error path — normal for
any target selected under §1), nest by scenario:

```
fixtures/<capability>/<scenario-id>/{input.json, database.sql, expected.json}
```

- **`input.json`** — the business-level request/command that triggers the behavior (sanitized
  per §5). Never a serialized framework request object; the business payload only.
- **`database.sql`** — the *minimal* seed script producing this scenario's preconditions, not a
  full database dump. Derived from the target's evidence (which tables/rows the behavior reads).
- **`expected.json`** — the business-level observation of legacy output (§4). This becomes the
  differential oracle once captured, sanitized, and reviewed (`ART-*` lifecycle:
  `DRAFT → REVIEW → VALIDATED`).

This skill records the convention and, per selected target, the *planned* scenario list (which
scenarios, why, what preconditions) — not the fixture files themselves.

## 4. Business-level observation format

**Never raw DB rows.** Audit columns, generated GUIDs/surrogate keys, and timestamps may
legitimately differ between legacy and modern (`DESIGN-BRIEF.md` §3) and must not appear as
compared fields. An observation is a business-level summary:

```json
{
  "outcome": "Approved",
  "entity_changes": [
    { "entity": "Order", "field": "Status", "from": "Pending", "to": "Shipped" }
  ],
  "computed_values": { "lateFee": 12.50 },
  "side_effects": {
    "emails_sent": [{ "template": "shipment-confirmation", "to_hash": "sha256:…" }],
    "external_calls": [{ "target": "PaymentGateway.Capture", "outcome": "success" }]
  },
  "errors": []
}
```

Rules: field names are business-meaningful, not column names; identifiers that must correlate
across `input.json`/`expected.json` are stable (hashed/tokenized) but internal-only surrogate
keys are omitted; every field present must be one the differential harness (`differential.md`)
can meaningfully compare — if a field can legitimately differ between runs, it is excluded or
given an explicit tolerance rule, never silently ignored at comparison time.

## 5. Production-capture and sanitization rules

Designing the capture procedure is in scope here; **executing** a production capture is not —
it requires live access to a production system, which is an operational activity gated by
explicit user authorization (network/data access beyond what's authorized, per `guardrails.md`
§1) and happens later, during the migration dev loop or shadow mode (`differential.md` §Shadow
mode), never during this read-only planning step.

The plan this step produces specifies:

- **Sanitization**: strip or deterministically pseudonymize PII (names, emails, phone, postal
  addresses, government/tax IDs) — pseudonyms preserve format and uniqueness so joins between
  `input.json`/`database.sql`/`expected.json` still resolve; secrets (connection strings, API
  keys, tokens) are never captured into a fixture — report `SECRET FOUND` per `guardrails.md` §2
  and redact at source.
- **Review gate**: a captured-and-sanitized fixture is `DRAFT` until a human or a dedicated
  review step promotes it to `VALIDATED`; only `VALIDATED` fixtures are trusted as differential
  oracles.
- **Authorization**: record a Decision Register entry (or note in `assumptions.md` if capture is
  not yet planned) naming which environments capture may draw from and who authorizes it —
  BMF never assumes production access is available.

## Output

`artifacts/characterization/{target-register.md, classification-register.md,
fixture-conventions.md}`, `decisions/DEC-CHAR-*.md` for definite-bug and capture-authorization
items, `unknowns/UNKNOWN-*.md` for any category recon evidence couldn't resolve. Return the
structured findings block; hand `CHAR-TARGET-*` refs and the classification register to
`testcontainers.md` and `differential.md`.
