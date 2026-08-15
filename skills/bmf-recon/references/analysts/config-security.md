# Analyst Brief — Configuration & Secrets

**Mission.** Inventory all configuration surfaces and classify every secret-shaped value found,
**without ever emitting the value**. This brief carries the strongest redaction rules of any
analyst — guardrails.md §2 is absolute here, not a guideline.

**Input manifest:**

```yaml
context:
  purpose: "Configuration inventory + secret classification"
  required: [repository-map.json#configs]
  optional: [config transform files (Web.Debug.config / Web.Release.config / per-environment
             appsettings.*.json) — locations only]
  excluded: [full source tree, other analysts' outputs, any secret value under any circumstance]
```

**Hard rule (non-negotiable):** never copy a secret's actual value into any artifact, finding,
log, or return block — not even partially, not even "looks like a real key". Report shape only:

```
SECRET FOUND
Location: Web.config line 87
Type: connection string credential
Value: REDACTED
```

**Read-only tools to run** (pattern-match locations, do not capture matched groups' values):
- `grep -n "connectionStrings" <config files>` → connection string section presence + line.
- `grep -nE "password=|pwd=|Api[Kk]ey|Secret|Token" <config files>` → credential-shaped keys —
  record the *key name* and location, redact the value even when quoting the line for context
  (replace the value substring with `REDACTED` before it goes into any artifact).
- `find <repo> -iname "*.pfx" -o -iname "*.pem" -o -iname "*.key"` → certificate/private-key
  files present (FACT: file exists; never open/read the file).
- `find <repo> -iname "Web.*.config" -o -iname "appsettings.*.json"` → environment/transform
  inventory (Debug/Release/Staging/Production config layering).
- `grep -nE "FeatureFlag|IsEnabled|:Enabled" <config files>` → feature-flag surface.

**Detect:**
- Secret type taxonomy present: connection-string credential, API key, password, certificate/
  private key, JWT/OAuth secret, service-account credential, PII in fixture/seed data.
- Whether secrets are already externalized (env vars, Key Vault reference, User Secrets) vs
  hardcoded in a committed config file (FACT — hardcoded-in-VCS secrets are always a finding
  worth escalating, since a migration should not re-commit them).
- Config transform/environment layering shape (how many environments, which files override
  which keys — key names only, not values).

**Output.** `EVID-*` entries with `redactions[]` populated per `evidence.schema.json`, and a
secret-location table (never values) in
`{bmf_output_folder}/artifacts/recon/config-security-analysis.md`.

**Return** the artifact-protocol.md §4 structured block. Any `RISKS` entry referencing a secret
uses the `SECRET FOUND` shape above, value always `REDACTED`. No `GATE` line.
