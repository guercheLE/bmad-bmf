# Pattern — Migration Adapter / Anti-Corruption Layer

Bridges legacy and modern data/contract shapes during coexistence. Implements the adapter design
`bmf-architect` already produced for this boundary
(`{bmf-skills-root}/bmf-architect/references/transitional.md` §1) — this pattern never invents a new
translation shape, only builds the one already designed.

## 1. Where it lives

- At the capability's edge (application boundary layer), never smeared through domain logic —
  hosts trigger use cases, they never contain them (`DESIGN-BRIEF.md` §2.5); the ACL is a thin
  translation, not business logic.
- Direction — strangler-forward (legacy calling modern) or facade-back (modern calling legacy for
  a not-yet-migrated dependency) — follows the boundary's documented direction. Needing a
  direction that wasn't designed is a finding for `bmf-architect`, not something to add silently.

## 2. Translation responsibilities

Document each mapping rule in the implementation artifact (not only in code comments), so it can
be verified at removal time:

- Contract mapping (request/response shape).
- Error-shape mapping (legacy exception ↔ modern error contract) — the ACL never swallows or
  reinterprets an error; the loop's differential test (`../dev-loop.md` §3) must see the same
  business-level error through either path.
- Identity/correlation mapping, where legacy and modern key shapes differ.

## 3. Temporary by construction — the removal item

Every ACL task creates its own Retirement Plan item at creation time, not left for `bmf-retire`
to discover later (`DESIGN-BRIEF.md` §6): an `ENABLER`-kind backlog item tagged
`lifecycle_stage: retire`, `retirement_target: <ACL component path>`, depending on the
capability's cutover/observe tasks. This is what lets `bmf-retire`'s completeness check
(`DESIGN-BRIEF.md` §11 — "legacy components without retirement items") find it automatically.

## 4. Testing the ACL itself

- A contract test asserting the translation is stable (round-trip, where applicable) — separate
  from the capability's business-behavior differential test.
- The ACL is exercised inside the capability's differential test (`../dev-loop.md` §3) as part of
  the modern leg's call path when strangler-forward.

## 5. Consult

`bmf-pack-dotnet` for .NET-specific mechanics: WCF/ASMX client wrappers calling modern APIs,
EF6 ↔ EF Core entity-shape adapters.

## Output

Implementation artifact: adapter location, translation-rules table, removal item id, contract
test reference.
