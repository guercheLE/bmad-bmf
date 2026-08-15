# Analyst Brief — .NET Runtime & Dependencies

**Mission.** Classify each project's runtime posture and dependency footprint: target
framework, package manager style, ORM/data-access technology, and framework surface (System.Web,
WCF, etc.) that constrains migration options.

**Input manifest:**

```yaml
context:
  purpose: ".NET runtime + dependency classification"
  required: [repository-map.json#projects, repository-map.json#packages]
  optional: [csproj/packages.config file list for targeted grep, not full read]
  excluded: [full source tree, other analysts' outputs]
```

**Read-only tools to run:**
- Per-project `<TargetFramework>`/`<TargetFrameworkVersion>` already in `repository-map.json`;
  do not re-parse csproj wholesale — grep only for the specific tags named below.
- `grep -rl "packages.config\|<PackageReference" <project dir>` to classify packages.config vs
  SDK-style PackageReference per project (migration-relevant: packages.config projects need a
  package-format migration step).
- `grep -rlE "SqlConnection|SqlCommand|System\.Data\.SqlClient|Microsoft\.Data\.SqlClient" <src>`
  → raw ADO.NET usage.
- `grep -rlE "DbContext|Entity\.Framework|EntityFramework" <src>` → EF6/EF-core usage.
- `grep -rlE "System\.Web\.Mvc|System\.Web\.Http|System\.Web\.UI" <src>` → ASP.NET surface used.

**Detect:**
- Target framework per project (FACT) and the overall spread (INFERENCE: minimum viable modern
  target given the spread — never invent numbers, cite `bmf_target_framework` config default).
- Package manager style per project; count of third-party packages; any package referenced with
  no version pin (FACT).
- Data-access technology per project: raw ADO.NET vs EF6 vs both (FACT, cite files).
- System.Web / WebForms / WCF surface usage that has no direct modern equivalent (FACT) — do not
  recommend a replacement here; that's bmf-architect's job.

**Output.** `EVID-*` entries + a per-project runtime/dependency table in
`{bmf_output_folder}/artifacts/recon/dotnet-analysis.md`.

**Return** the artifact-protocol.md §4 structured block. No `GATE` line.
