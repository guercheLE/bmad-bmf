# legacy-mini fixture

A miniature migration-program model exercising the deterministic scheduler
(`skills/bmf-schedule/tools/bmf-schedule.mjs`) and demonstrating the BMF backlog/wave
contracts end to end.

## Shape

- **W0 Foundation** (foundation-first rule): `EPIC-001` Migration Foundation (test
  infrastructure → Testcontainers → differential harness; observability) and `EPIC-002`
  Strangler Routing Foundation (routing entry point, idempotency/job-ownership store).
- **W1 Customer**: `EPIC-003` Customer Registration (characterize → implement slice →
  differential) and `EPIC-004` Customer Search — independent epics that parallelize inside
  the wave; a `PREFERRED_ORDER` edge shows non-blocking ordering.
- **W2 Orders**: `EPIC-005` Order Processing — a worker migration that hard-depends on the
  W0 idempotency store (cross-wave forward dependency) and on W1 registration fixtures.

Tasks carry three-point estimates (PERT) and role requirements; `capacity.json` constrains
the resource-constrained schedule (2 backend, 1 QA, 1 devops).

## Run it

```bash
node skills/bmf-schedule/tools/bmf-schedule.mjs examples/fixtures/legacy-mini/model --out /tmp/bmf-demo
```

Expected: 3 sequential waves separated by milestone barriers, epic bars overlapping inside
each wave, an 8-task critical path (foundation → registration → orders), and
`schedule.json` + `gantt/executive.mmd` + `gantt/engineering.mmd` + `gantt/burnup.md`.

## Break it

```bash
node skills/bmf-schedule/tools/bmf-schedule.mjs examples/fixtures/legacy-mini/model-broken --check
```

`model-broken/dependencies.json` injects a **backward cross-wave dependency** (a W2 task
blocking a W1 task) and a **cycle** — the validator must reject both with exit code 1
(`BACKWARD_DEP`, `CYCLE`) and never produce a schedule from an invalid DAG.
