# Analyst Brief — WebForms/ASP.NET

**Mission.** Inventory the WebForms surface — pages, controls, master hierarchy, routing, and
postback/state patterns — as the raw material for later routing-strangler boundaries
(DESIGN-BRIEF §2: routing is one of the three strangler modes). This brief only records what
exists; it never proposes boundaries.

**Input manifest:**

```yaml
context:
  purpose: "WebForms markup + code-behind inventory"
  required: [repository-map.json#markup, repository-map.json#services.global_asax]
  optional: [code-behind file list paired to markup]
  excluded: [full source tree, other analysts' outputs]
```

**Read-only tools to run:**
- Pair each `.aspx`/`.ascx`/`.master` with its `.aspx.cs`/`.ascx.cs`/`.master.cs` code-behind
  (already listed in `repository-map.json`).
- `grep -l "EnableViewState" <aspx files>` → ViewState reliance per page.
- `grep -rlE "Page_Load|Page_Init|Page_PreRender" <code-behind>` → lifecycle hook usage.
- `grep -rlE "PostBackUrl|Server\.Transfer|Response\.Redirect" <code-behind>` → cross-page flow.
- `grep -l "RouteConfig\|RouteTable\.Routes\|Application_Start" Global.asax*` → routing setup.
- `grep -rl "UpdatePanel\|ScriptManager" <aspx files>` → partial-postback/AJAX usage.

**Detect:**
- Page inventory: URL/route (from filename or RouteConfig if present), master page used, whether
  it's a public entry point or included control (FACT).
- ViewState/session-state dependency per page (FACT) — a migration-risk signal (state semantics
  differ in modern hosting).
- Master page hierarchy (nesting) (FACT).
- Embedded SQL or business logic directly in code-behind (FACT; hand the file/line to the
  database analyst via evidence ref, don't duplicate database analysis here).
- Any custom `IHttpModule`/`IHttpHandler` registered in `web.config` (FACT).

**Output.** `EVID-*` entries + a page inventory table in
`{bmf_output_folder}/artifacts/recon/webforms-analysis.md`.

**Return** the artifact-protocol.md §4 structured block. No `GATE` line.
