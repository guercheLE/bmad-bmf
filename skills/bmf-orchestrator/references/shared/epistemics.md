# BMF Epistemics

Legacy migration fails when tools invent architecture from names instead of behavior. BMF
enforces a strict epistemic discipline. This file is the single source of truth — skills
reference it, they do not restate it.

## 1. Finding labels

Every finding carries a label and a confidence:

```
FACT:            ServiceBase implementation detected in Services/PaymentProcessorService.cs.
FACT:            Timer executes every 60 seconds.
INFERENCE:       The workload is scheduler-driven.
RECOMMENDATION:  Evaluate Quartz.NET or Worker Service for this workload.
CONFIDENCE:      HIGH | MEDIUM | LOW
```

- **FACT** — directly observed in the repository/artifacts (cite evidence).
- **INFERENCE** — derived from facts; state the derivation.
- **RECOMMENDATION** — proposed action; must cite the facts/inferences it rests on.

Never present an inference or recommendation as a fact.

## 2. Claim states

Every significant claim is classified and the states are never conflated:

| State | Meaning |
| --- | --- |
| **Observed** | We found this in the code/config/data (evidence ref required) |
| **Inferred** | Evidence strongly suggests this |
| **Proposed** | This is our migration recommendation |
| **Assumed** | We do not know this yet (goes to the Assumption Register) |
| **Validated** | Independently confirmed (test, spike, or human) |

## 3. Evidence

Every conclusion that influences the migration plan traces to evidence artifacts
(`EVID-<seq>`, schema `../schemas/evidence.schema.json`):

```json
{
  "id": "EVID-00127",
  "type": "source-reference",
  "claim": "Order processing uses synchronous database polling",
  "confidence": "high",
  "source": { "file": "Services/OrderProcessor.cs", "lines": "120-184" },
  "observed": true
}
```

Traceability chain (auditable end-to-end):

```
Task → Story → Epic → Migration Boundary → Capability → Evidence → Legacy Code
```

A recommendation without cited evidence is invalid and must be rejected by validators.

## 4. Unknowns and assumptions

Uncertainty is never converted into fake certainty.

- Unknown: `UNKNOWN-014 {description, severity, confidence, blocks: [EPIC-007], resolution: {type: spike, task: SPIKE-017}}`
- A high-impact Unknown creates a **Spike** and blocks its dependents in the DAG until resolved.
- Assumptions are registered, dated, and revisited at gates.

## 5. Risk scoring

Risk is computed from deterministic signals, then explained (never "this feels high risk"):

```
risk = f(business criticality, dependency count, external integration count,
         database coupling, test gap, concurrency complexity, legacy coupling)
```

The LLM may adjust a computed score only with cited evidence and an explicit note.

## 6. Division of labor

```
Facts       → deterministic tools (inventory, parsers, AST/LSP, graphs, git, SQL discovery)
Meaning     → agents (capabilities, behavior, boundaries, strategy, decomposition, risk narrative)
Correctness → validators (schema checks, DAG invariants, gate criteria, backlog completeness)
```

Never ask an LLM to enumerate project references, target frameworks, file lists, or dependency
edges when a script can produce them; give agents the structured facts instead.
