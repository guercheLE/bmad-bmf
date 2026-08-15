# Analyst Brief — Database & Data-Access

**Mission.** Enumerate what SQL Server objects and behaviors the legacy system depends on, and
explicitly flag which behaviors **must be validated against a real SQL Server** (DESIGN-BRIEF §3:
Testcontainers, never EF InMemory/SQLite substitutes for behavior-critical DB work).

**Input manifest:**

```yaml
context:
  purpose: "Database dependency + SQL-Server-only-behavior inventory"
  required: [dotnet.md ADO.NET/EF evidence refs, webforms.md embedded-SQL evidence refs]
  optional: [config files' connectionStrings *locations* only, never values]
  excluded: [full source tree, other analysts' outputs, actual connection string values]
```

**Read-only tools to run:**
- `grep -rnE "CREATE TRIGGER|CREATE PROCEDURE|CREATE FUNCTION" <sql/*.sql, migrations dirs>` →
  server-side logic that cannot be characterized from C# alone.
- `grep -rnE "TransactionScope|IsolationLevel|SqlTransaction" <src>` → explicit transaction/
  isolation usage.
- `grep -rnE "IDENTITY|NEWSEQUENTIALID|ROWVERSION|COMPUTED" <sql/*.sql>` → identity/sequence/
  computed-column reliance.
- `grep -rnE "DATETIME2?|SYSDATETIME|COLLATE" <sql/*.sql, src>` → datetime/collation-sensitive
  comparisons (classic behavioral-drift source across engines).
- `grep -rlE "CONTAINSTABLE|FREETEXT|FullTextSearch" <sql/*.sql, src>` → full-text search.
- `grep -rlE "SqlProcedure|CLR" <sql/*.sql>` → CLR stored procedures.

**Flag as "must validate against real SQL Server"** (list explicitly, cite evidence): triggers,
computed/persisted columns, stored-procedure business logic, explicit isolation levels, identity/
sequence generation order dependencies, collation-sensitive string comparison, full-text search,
CLR procs, cross-database queries, linked servers. Each is a FACT (object exists) plus an
INFERENCE (why it resists an in-memory substitute) — cite both.

**Detect:** connection string *locations* (file + line) only — never the value; hand off to
config-security.md for redaction classification rather than reproducing it. Table/view/proc
names actually referenced from application code (cross-reference dotnet.md's ADO.NET/EF hits).

**Output.** `EVID-*` entries + the SQL-Server-validation-required list in
`{bmf_output_folder}/artifacts/recon/database-analysis.md`.

**Return** the artifact-protocol.md §4 structured block. No `GATE` line.
