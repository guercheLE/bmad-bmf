# Pattern — Data Migration (Dual-Write / Read-Switch / Reconciliation)

Applies when a capability's task actually moves a system of record — not the common
`bmf_database_strategy: preserve` case (same schema, both systems read/write it; that needs only
`adapter-acl.md`, not this pattern). Database engine/target changes are a human decision
(`guardrails.md` §3, `DEC-DATABASE-*`) — this pattern implements only what a `DECIDED` entry
selected, or documents which still-open option is being trialed; it never chooses the target.

## 1. Dual-write

Modern writes go to both the legacy store and the new store/shape for a transition window;
legacy remains the system of record until the read-switch (§2). Every dual-write is wrapped so a
failure on the **secondary** write never fails the primary business operation — log it and let
reconciliation (§3) catch the gap, never block the primary path on the secondary. State
explicitly, per capability, which store is authoritative during dual-write.

## 2. Read-switch

Reads flip from legacy to modern behind the same routing/ownership mechanism as
`strangler-implementation.md` — never before dual-write has been reconciling clean for the agreed
window (§3). Read-switch is reversible: flipping back to legacy reads must be exercised at least
once before this task leaves the wave (rollback verification, `guardrails.md` §7).

## 3. Reconciliation

A scheduled reconciliation job/report compares old vs new store **business-level** state — never
a raw-row diff on generated keys/audit columns/timestamps (`DESIGN-BRIEF.md` §3) — during the
dual-write window. Divergences are classified exactly like differential-test divergences
(`../dev-loop.md` §5): never silently "fixed" by overwriting one side without understanding why
they diverged. Read-switch (§2) proceeds only after reconciliation reaches a clean run rate over
the recorded observation window.

## 4. Retiring the bridge

Dual-write code is itself a temporary bridge — it gets its own Retirement Plan item exactly as
`adapter-acl.md` §3 describes, created at the same time this pattern's task is created, not left
for later discovery.

## 5. Consult

`bmf-pack-dotnet` for ADO.NET/EF6-specific dual-write/CDC mechanics and SQL Server-specific
reconciliation query patterns.

## Output

Implementation artifact: strategy applied (dual-write/read-switch), authoritative-store
statement, reconciliation job reference + clean-run evidence, rollback-verified flag, removal
item for the dual-write bridge.
