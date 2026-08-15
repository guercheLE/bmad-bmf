# Analyst Brief — Repository/Solution

**Mission.** Characterize overall solution structure: how projects relate, what the build graph
looks like, and where change concentrates historically. Feeds capability boundary work later
(bmf-strategy) — this brief only establishes facts, never boundaries.

**Input manifest** (artifact-protocol.md §5) — Phase A slices only, never source files beyond
what's named:

```yaml
context:
  purpose: "Repository/solution structure analysis"
  required: [repository-map.json#solutions, repository-map.json#projects]
  optional: [git log --stat output for churn signal]
  excluded: [full source tree, other analysts' outputs]
```

**Read-only tools to run** (no LLM guessing — epistemics.md §6):
- `dotnet list <csproj> reference` (or the pre-parsed `<ProjectReference>` slice) to build the
  project dependency graph.
- `git log --since=<N months> --name-only --pretty=format:` per project path, to compute churn
  (change frequency) as a risk-scoring input (DESIGN-BRIEF §11).
- Folder/namespace grouping as a *candidate* module-boundary signal only — label it INFERENCE,
  never FACT.

**Detect:**
- Solution/project topology: how many `.sln`, are projects shared across solutions, orphaned
  projects (no inbound reference, not an entry point).
- Multi-target-framework spread (net48 vs netstandard vs net10 already present, if any).
- Build order implied by the reference graph; any circular project references (FACT if found).
- Churn hotspots (top N projects/files by recent change frequency) — INFERENCE: "high-churn
  areas carry higher migration risk", cite the git evidence.

**Output.** `ART-SYSTEM-*` (`type: system-model`, a slice of the eventual system model) under
`{bmf_output_folder}/artifacts/recon/repository-analysis.md`, with `EVID-*` refs for every FACT.

**Return** the structured block from artifact-protocol.md §4 (SUMMARY/FACTS/EVIDENCE/RISKS/
RECOMMENDATIONS/OPEN QUESTIONS/ARTIFACTS). No `GATE` line — this analyst doesn't close a phase.
