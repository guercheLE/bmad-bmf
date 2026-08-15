# Phase A — Deterministic Inventory

Facts come from commands, never from LLM guessing (epistemics.md §6, DESIGN-BRIEF §10). Every
command below is read-only. Run them against `path` (the target repo root, call it `$REPO`).
Write raw output to `{bmf_output_folder}/artifacts/recon/repository-map.json` and mint an
`EVID-<seq>` (registry-allocated, `evidence.schema.json`) for each fact category — one file may
hold many artifacts (artifact-protocol.md §1), so append all of Phase A's evidence to
`{bmf_output_folder}/artifacts/recon/evidence.md`.

## 1. Solutions & projects

```
find "$REPO" -type f -iname "*.sln"
find "$REPO" -type f -iname "*.csproj"
# target framework per project (SDK-style and legacy both)
grep -H -E "<TargetFramework(Version)?>" $(find "$REPO" -iname "*.csproj")
# project references (build graph edges)
grep -H "<ProjectReference" $(find "$REPO" -iname "*.csproj")
# optional, if `dotnet` CLI is available and the sln loads cleanly:
dotnet sln "<path.sln>" list
```

## 2. Packages

```
find "$REPO" -type f -iname "packages.config"
grep -H "<package " $(find "$REPO" -iname "packages.config")
grep -H "<PackageReference" $(find "$REPO" -iname "*.csproj")
```

## 3. Configuration files

```
find "$REPO" -type f -iname "web.config"
find "$REPO" -type f -iname "app.config"
find "$REPO" -type f -iname "*.config" -not -iname "web.config" -not -iname "app.config"
find "$REPO" -type f -iname "appsettings*.json"
```
Do not print `<connectionStrings>`/`<appSettings>` values here — location only. Redaction is
config-security.md's job; Phase A records *where*, never secret contents.

## 4. WebForms markup

```
find "$REPO" -type f \( -iname "*.aspx" -o -iname "*.ascx" -o -iname "*.master" \)
# code-behind pairing
find "$REPO" -type f -iname "*.aspx.cs" -o -iname "*.ascx.cs" -o -iname "*.master.cs"
```

## 5. Services & entry points

```
find "$REPO" -type f -iname "*.asmx"
find "$REPO" -type f -iname "*.svc"
find "$REPO" -type f -iname "Global.asax"
# ServiceBase implementations (Windows Services)
grep -rl -E "class .*: *ServiceBase|: *System\.ServiceProcess\.ServiceBase" "$REPO" --include=*.cs
```

## 6. Test projects

```
grep -rl -E "IsTestProject>true|Microsoft\.NET\.Test\.Sdk|nunit|xunit|Microsoft\.VisualStudio\.TestTools" "$REPO" --include=*.csproj
```

## 7. Assemble `repository-map.json`

```json
{
  "solutions": ["<paths>"],
  "projects": [
    { "path": "...", "target_framework": "...", "kind": "webforms|winservice|wcf|library|test|unknown",
      "references": ["<project paths>"] }
  ],
  "packages": [{ "project": "...", "id": "...", "version": "..." }],
  "configs": ["<paths, no values>"],
  "markup": ["<.aspx/.ascx/.master paths>"],
  "services": { "asmx": [], "svc": [], "global_asax": [], "service_base_impls": [] },
  "test_projects": ["<paths>"]
}
```

`kind` is a first-pass classification from filename/extension evidence only (e.g. a project
containing `.aspx` files is `webforms`; a project containing a `ServiceBase` subclass is
`winservice`) — specialists refine this with behavioral evidence in Phase B, they do not
re-derive the raw file lists.

## 8. Evidence entries

For every category above, write one `EVID-<seq>` per non-trivial claim, e.g.:

```json
{ "id": "EVID-00001", "type": "build-reference", "claim": "3 .sln files, 47 .csproj files found",
  "confidence": "high", "observed": true, "source": { "tool": "find" } }
{ "id": "EVID-00002", "type": "source-reference",
  "claim": "Services/PaymentProcessorService.cs implements ServiceBase",
  "confidence": "high", "observed": true,
  "source": { "file": "Services/PaymentProcessorService.cs", "lines": "1-1", "tool": "grep" } }
```

IDs are allocated by the registry (`registry.allocate("EVID")`), never invented locally
(artifact-protocol.md §1, concurrency rule 10). This file and `repository-map.json` are the
`required` manifest slices every Phase B analyst manifest points into — analysts read only the
sub-slice their brief names, never the whole file.
