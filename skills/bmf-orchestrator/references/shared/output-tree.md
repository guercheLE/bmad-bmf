# BMF Output Tree

Everything BMF produces on a target project lives under the configured output root
(`bmf_output_folder`, default `{project-root}/.migration/`). This layout is the contract all
skills write into and read from; machine-readable mirrors under `.model/` are what the
deterministic tools consume.

```
.migration/
├── manifest.json                  # run state: current phase/state, active wave, gate history,
│                                  # last-completed step — makes every phase resumable
│
├── registry/
│   ├── index.json                 # artifact registry (see artifact-protocol.md §2)
│   ├── sequences.json             # central ID/sequence allocator state
│   └── locks/                     # <resource-id>.lock lease files
│
├── artifacts/                     # canonical artifact files (a file may hold many artifacts;
│                                  # the registry maps IDs → file + line ranges)
│   ├── recon/                     # evidence + specialist findings
│   ├── architecture/
│   ├── planning/
│   └── implementation/
│
├── 01-current-state/              # human-readable current-state reports
│   ├── system-overview.md
│   ├── architecture.md
│   └── inventory: projects/frameworks/packages/entrypoints (json)
│
├── 02-capabilities/
│   ├── capability-map.md
│   ├── capabilities.json
│   └── context-map.md
│
├── 03-target/
│   ├── principles.md
│   ├── options.md                 # evaluated alternatives (frontend, workers, data…)
│   ├── selected-decisions.md      # mirror of resolved Decision Register entries
│   └── architecture.md            # target + transitional architecture
│
├── 04-migration/
│   ├── boundaries.json
│   ├── dependency-graph.json
│   ├── risks.md
│   ├── assumptions.md
│   └── rollback-strategy.md
│
├── 07-backlog/
│   ├── program.md
│   ├── epics/    EPIC-xxx.md      # one file per epic (epic summary + story list)
│   └── stories/  STORY-xxx.yyy.md # one file per story; tasks are checklists INSIDE the
│                                  # story file (BMad convention) — no separate task files.
│                                  # Task-level detail is mirrored to .model/backlog.json
│                                  # because the scheduler needs task granularity.
│
├── 08-planning/
│   ├── team-capacity.yaml
│   ├── constraints.yaml
│   ├── scenarios/                 # conservative.yaml / balanced.yaml / accelerated.yaml
│   ├── waves/                     # wave-00.md … (entry/exit criteria, milestone definition)
│   ├── schedule.json              # deterministic scheduler output
│   └── gantt/
│       ├── executive.mmd
│       ├── engineering.mmd
│       └── burnup.md
│
├── decisions/                     # DEC-xxx.md  (Decision Register)
├── unknowns/                      # UNKNOWN-xxx.md + assumptions register
├── gates/                         # gate artifacts, one per gate evaluation
│
├── reports/
│   ├── executive-summary.md
│   ├── migration-plan.md
│   └── testing-strategy.md
│
└── .model/                        # machine-readable mirrors (tool input/output)
    ├── system.json
    ├── capabilities.json
    ├── dependencies.json
    ├── backlog.json
    ├── waves.json
    └── schedule.json
```

Rules:

- Skills write human-readable artifacts and keep `.model/*.json` mirrors in sync; the
  deterministic scheduler and validators consume only `.model/` + `registry/`.
- `manifest.json` is updated after every completed step (atomic write) so a crashed or resumed
  run continues from the last completed step instead of re-deriving anything.
- Directory numbering (01/02/03/04/07/08) is stable API; do not renumber.
