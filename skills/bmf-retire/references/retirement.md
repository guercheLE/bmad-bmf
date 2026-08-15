# Retirement Sequence

## 1. Inputs (context manifest)

```yaml
context:
  purpose: "Retire <component> for CAP-014 now that cutover observation has passed"
  required:
    - ART-CUTOVER-...            # the Observe report, verdict: PASS, window.end
    - ART-BND-0xx                # legacy.entry_points/services/database/integrations — the exact footprint
    - ART-STORY-0xx.yyy           # the RETIRE-stage story: its Retirement Plan checklist + DoD
    - 04-migration/dependency-graph.json   # to check other live dependents of shared components
    - 02-capabilities/context-map.md       # capability ownership boundaries for shared components
  optional:
    - ART-EVID-...               # prior recon evidence identifying the component's files/config
  excluded:
    - <unrelated capabilities' code>
    - <raw repository outside this component's footprint>
```

## 2. Per-component retirement sequence (general)

**Preconditions** — verified here, produced elsewhere:

1. **Validated in production** — the capability's `ART-CUTOVER-...` Switch record shows the
   ownership transfer executed (or, for a `pattern: retire` boundary that never ran a runtime
   cutover, the DISCOVER-stage story confirms the component is dead/duplicate, citing evidence).
2. **Observation expired** — the Observe report's `window.end` has passed with `verdict: PASS`
   and no unresolved rollback trigger.

**Actions** — performed and recorded by this skill, each with evidence before the next step
starts:

3. **Disable the legacy path.** Confirm (don't re-do) that the mechanism which used to route or
   schedule work to legacy is off — this is normally already true post-Switch. Cite the switch
   record as evidence; if drift is found (legacy still reachable), fix that first and record it as
   a finding, not a silent step.
4. **Remove references.** Locate every call site, config entry, menu/link, scheduled-job
   registration, and build reference pointing at the component using deterministic reference
   search (grep/LSP "find references"); remove each one; the "zero remaining references" claim is
   only valid once the search evidence is attached.
5. **Delete code/config/deployment.** Remove the legacy source files, config sections, and
   deployment artifacts (IIS site content, MSI/WiX components, CI pipeline steps referencing the
   component). **Point of no return** — requires an explicit human confirmation recorded on the
   retirement record (§6) before this step executes.
6. **Uninstall the service** (where the component is actually installed/registered on a host —
   Windows Service, scheduled task, IIS app pool, deployed job): explicitly uninstall/unregister it
   on every target host through the same mechanism used to install it, not a manual ad hoc delete.
   Skip this step (mark N/A with a reason) for components that were never separately installed,
   e.g. a single class library.

## 3. WebForms-page specific sequence

Applies when the boundary's `legacy` block names `.aspx`/`.ascx`/`.master` entry points.

1. Confirm the strangler routing rule or IIS URL Rewrite rule that pointed at this page is already
   off (step §2.3); this is usually true post-Switch.
2. Reference search across the legacy solution for: `Response.Redirect`/`Server.Transfer` targets,
   `PostBackUrl` values, `<asp:HyperLink>`/menu/`SiteMapNode` entries, and any other page's
   code-behind referencing this page's URL or type — zero remaining, evidenced.
3. Remove this page's `<location>`/`<sessionState>`/`<authorization>` scoping and any handler
   registration from `Web.config`; remove its `SiteMapNode` from the site map.
4. Remove `App_Code`/`App_GlobalResources` `.resx` entries used **only** by this page — check for
   other consumers first (a shared resource file is not deleted, only this page's exclusive keys
   are, if the format allows partial removal; otherwise defer per §5).
5. Remove the page's compile items (`.aspx`, `.aspx.cs`/`.vb`, `.ascx` if exclusive to it) from the
   `.csproj`; delete the files.
6. Do **not** delete a shared `.master` page or a `.ascx` control still referenced by other,
   not-yet-retired pages — defer that specific file per §5, document which other pages still use
   it.
7. Confirm the legacy WebForms application still builds after removal, when other pages remain
   (`guardrails.md` §7) — cite the build result as evidence, not an assumption.

## 4. Windows-Service specific sequence

Applies when the boundary's `legacy` block names a `ServiceBase`/Windows-Service entry point.

1. Confirm the service is already stopped and its scheduling/ownership claim released (step
   §2.3); this is usually true post-Switch.
2. Disable auto-start on every host where it's registered.
3. Remove it from the service-installer project (`ServiceProcessInstaller`/`ServiceInstaller`, or
   the WiX `ServiceInstall` element) and from deployment scripts (MSI/WiX, PowerShell DSC, Ansible
   playbook, or IaC templates if cloud-hosted).
4. Remove monitoring/alerting rules and health-check registrations tied to the service name — a
   dangling alert on a retired service is a common source of false pages.
5. Reference search the solution for other projects that depend on shared code living inside this
   service's project (a project-reference or shared-library check, not just call-site search);
   zero remaining, evidenced, before deleting the project. A dependency found here is a shared
   component — defer per §5.
6. Delete the service project/`.csproj`.
7. **Uninstall the service from every target host** through the same mechanism used to install it
   (`sc.exe delete` / `Remove-Service` / the installer's own uninstall path), and remove its entry
   from any environment inventory/CMDB the team tracks — deleting the source without uninstalling
   the running service leaves a zombie process in production.

## 5. Legacy-stays-buildable-until-retired rule

`guardrails.md` §7, binding: *"The legacy system stays buildable and runnable until every
capability it serves is validated in production and formally retired."* Applied here:

- Before step §2.5 (delete) on **any** component, check `04-migration/dependency-graph.json` and
  `02-capabilities/context-map.md` for other capabilities that (a) are not yet retired and (b)
  depend on this exact component. If found, **do not delete it** — retire only this capability's
  own exclusive footprint (its own call sites, its own config entries), leave the shared component
  in place, and record the deferral: which capability still needs it, and the evidence.
- After every deletion that is not the program's final one, confirm the legacy solution/build
  still succeeds — a deterministic check (build command), cited as evidence, never assumed.
- Only when a component has zero remaining live dependents does full deletion proceed; the final
  component's retirement, once every capability the legacy system served has retired, is the
  terminal case where the legacy system itself may be fully decommissioned.

A deferral recorded this way is not a gate failure by itself (§6) — it is the correct, evidenced
behavior this rule requires. The gate fails only when a deferral is asserted without dependency
evidence, or when a component's own exclusive footprint (not the shared remainder) is left
incomplete.

## 6. Delete/uninstall approval record

Before step §2.5 or §2.6 executes on a component, record:

```yaml
approval: { approver: null, approved_at: null, scope: <files/hosts about to be deleted or uninstalled> }
```

populated only by the human's explicit confirmation, surfaced in chat — never inferred from an
earlier approval of the switch or of a different component. This mirrors `bmf-cutover`'s
switch-approval discipline (`bmf-cutover/references/cutover.md` §3.2): deletion is irreversible,
so it gets the same treatment reversible-but-risky ownership transfer gets.

## 7. RETIREMENT gate — "nothing meaningful remains on the legacy path"

Evaluate against `gate.schema.json` (`gate: "RETIREMENT"`). Required checks:

- [ ] Zero remaining references to the component (evidenced by reference search)
- [ ] Legacy path confirmed disabled (route/flag/job unregistered), re-cited from the switch record
- [ ] Code/config/deployment deleted where exclusive, or explicitly deferred with dependency
      evidence (§5) — not silently skipped
- [ ] Service uninstalled from every target host, where applicable
- [ ] Legacy solution/build still succeeds (if other components remain) OR full decommission
      confirmed (if this is the program's final component)
- [ ] The RETIRE-stage story's Definition of Done fully checked
      (`bmf-plan/references/stories.md` §5)
- [ ] Cutover Observe `verdict: PASS`, window expired, cited as evidence
- [ ] Delete/uninstall approval record (§6) populated with a real approver and timestamp

`PASS` — every check satisfied, any deferrals are evidenced and justified per §5.
`CONCERNS` — e.g. code deleted and references removed, but a runbook or doc still mentions the
legacy component; acknowledge explicitly in the gate record, don't block on it.
`FAIL` — an unjustified deferral (no dependency evidence), an unproven "zero references" claim, a
missing approval record, or the legacy build broken with other components still depending on it.
`FAIL` blocks the transition (`guardrails.md` §8); name exactly which check failed.

## 8. Registration & output tree

- File: `artifacts/implementation/retirement-<component-id>.md`, `type: retirement-plan` in the
  registry, id `ART-RETIRE-<seq>`.
- Gate artifact: `gates/RETIREMENT-<component-id>.md`, one record per gate evaluation, conforming
  to `gate.schema.json`.
- Update `.model/backlog.json`: the RETIRE-stage story's `status` → `retired`.
- Update `02-capabilities/capabilities.json`: the capability's status → `retired` once every one of
  its components clears this gate.
- Update `manifest.json` for resumability.

## 9. Delegation

- `reference-search-analyst` — `PARALLEL_SAFE` across independent components; deterministic
  tool-driven (grep/LSP), proves zero-references claims; never asserts a claim it can't cite.
- `shared-dependency-checker` — `SEQUENTIAL` gatekeeper before any delete step; reads
  `dependency-graph.json` + `context-map.md`.
- Delete/uninstall execution — never delegated to an autonomous subagent ahead of the recorded
  human confirmation (§6); the confirmation itself is the human's own action, not simulated by any
  agent.
