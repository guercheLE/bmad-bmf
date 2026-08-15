# Analyst Brief — External Integration

**Mission.** Enumerate every inbound/outbound integration the legacy system has, as candidates
for contract tests later (DESIGN-BRIEF §11 final-validator check: "integrations without contract
tests" is a backlog defect).

**Input manifest:**

```yaml
context:
  purpose: "External integration inventory"
  required: [repository-map.json#services.asmx, repository-map.json#services.svc,
             repository-map.json#configs (locations only)]
  optional: [dotnet.md package list for HTTP/messaging client libraries]
  excluded: [full source tree, other analysts' outputs, config values]
```

**Read-only tools to run:**
- `grep -rlE "HttpClient|WebRequest|WebClient|RestSharp|Flurl" <src>` → outbound HTTP.
- `grep -rlE "SmtpClient|MailMessage" <src>` → email sending.
- `grep -rlE "MessageQueue|RabbitMQ|IModel|ServiceBusClient|Kafka" <src>` → messaging.
- `grep -rlE "FileShare|UNC path pattern \\\\\\\\|SFTP|FtpWebRequest" <src>` → file-based
  integration.
- `<serviceModel>` sections in `web.config`/`app.config` → WCF client/service endpoints (list
  endpoint addresses and bindings; redact any embedded credentials).
- `*.asmx`/`*.svc` files already in `repository-map.json` → inbound SOAP/WCF surface.

**Detect:**
- Direction (inbound/outbound), protocol, and counterpart system name if discoverable from
  config/comments (FACT if named, INFERENCE if guessed from endpoint shape — label accordingly).
- Synchronous vs fire-and-forget usage pattern (FACT, cite call site).
- Any retry/circuit-breaker/timeout handling already present (FACT: present/absent) — a resilience
  gap signal for risk scoring.
- Authentication mechanism used per integration, *type only* (e.g. "API key header",
  "Windows auth"), never the credential value (guardrails.md §2).

**Output.** `EVID-*` entries + an integration inventory table (with a contract-test-candidate
flag per row) in `{bmf_output_folder}/artifacts/recon/integration-analysis.md`.

**Return** the artifact-protocol.md §4 structured block. No `GATE` line.
