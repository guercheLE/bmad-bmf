# Analyst Brief — Existing Test Coverage

**Mission.** Map capability surface → existing protection, producing the test-gap signal the
DESIGN-BRIEF risk formula consumes (`risk = f(..., test gap, ...)`, §11) and the raw material
bmf-characterize needs to plan characterization/golden-master work.

**Input manifest:**

```yaml
context:
  purpose: "Existing test coverage inventory"
  required: [repository-map.json#test_projects]
  optional: [repository-map.json#projects (to map test project → project under test by naming
             convention or ProjectReference)]
  excluded: [full source tree, other analysts' outputs, test method bodies]
```

**Read-only tools to run:**
- For each test project, identify its framework: `grep -l "NUnit\|xunit\|MSTest" <csproj>`.
- `grep -c "\[Test\]\|\[Fact\]\|\[TestMethod\]"` per test file → test count per file (a count,
  not content — do not read assertion bodies).
- Map test project → system-under-test project via `<ProjectReference>` (already in
  `repository-map.json`) or naming convention (`Foo.Tests` → `Foo`).
- `grep -rlE "Testcontainers|TestServer|WebApplicationFactory" <test src>` → integration-style
  tests already present (vs pure unit tests) — relevant because DESIGN-BRIEF mandates real
  infrastructure (Testcontainers), never in-memory substitutes, for behavior-critical work.

**Detect:**
- Per system-under-test project: test project(s) covering it (FACT), approximate test count
  (FACT), test style — unit-only vs has integration tests (FACT).
- Projects/areas with **zero** mapped test project — an explicit FACT, not a silent omission;
  this is the highest-signal input to the test-gap risk factor.
- Any existing characterization/approval/golden-master pattern already in use (FACT if found —
  don't assume none exists).

**Output.** `EVID-*` entries + a coverage-map table (`project → test project → count →
unit/integration`) in `{bmf_output_folder}/artifacts/recon/test-coverage-analysis.md`. This
table is a `required` input to bmf-characterize; do not restate it there, reference it.

**Return** the artifact-protocol.md §4 structured block. No `GATE` line.
