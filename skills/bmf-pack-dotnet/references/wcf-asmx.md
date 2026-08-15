# .NET Technology Pack — WCF / ASMX Migration

Deepens `detection.md` §2–§3 and `migration-map.md`'s WCF/ASMX rows. Flagged **high-risk** in
scope: WCF's replacement space has no single mechanical answer (CoreWCF, gRPC, REST are options
with real, evidence-dependent tradeoffs — guardrails.md §3), and the caller population is often
**not fully controllable** (external/third-party clients that cannot be forced to re-point).
Consumed by `bmf-recon` (dotnet/integration analysts, per-endpoint inventory),
`bmf-strategy`/`bmf-architect` (Decision Register), and `bmf-implement`/`bmf-characterize`
(contract-preservation tests). This file never runs commands or writes evidence itself
(SKILL.md Guardrails) — it supplies the inventory dimensions, options tables, and test recipes
the calling skill executes and cites.

## 1. Per-endpoint inventory dimensions

Every `.svc`/`.asmx` endpoint needs its own row — WCF/ASMX endpoints in the same solution
routinely differ on every dimension below, so a solution-level "we use WCF" finding is not
actionable. Each dimension is a `detection.md`-style deterministic check.

| Dimension | Detect via | Evidence type | Why it matters |
| --- | --- | --- | --- |
| Contract shape | `[ServiceContract]`/`[OperationContract]` signatures (`detection.md` §2); for ASMX, `[WebMethod]` signatures (§3) | source-reference | Determines whether the target can be a straight RPC mapping or needs contract redesign (e.g. `ref`/`out` params, `IExtensibleDataObject`) |
| Binding | `grep -rlE "basicHttpBinding\|wsHttpBinding\|netTcpBinding\|netNamedPipeBinding\|netMsmqBinding\|webHttpBinding" web.config* app.config*` | config-reference | Binding constrains every downstream option (§2) — `netTcpBinding`/`netNamedPipeBinding` have no HTTP-based target without a client-visible protocol change |
| Security mode | `grep -A5 "<security mode=" web.config* app.config*` (capture `mode` attribute + `<transport>`/`<message>` child) | config-reference | `message`-mode WS-Security (WS-* stack) has no REST/gRPC equivalent; `transport`-mode (TLS) maps cleanly |
| Session / callback usage | `grep -rn "SessionMode\.Required\|\[OperationContract(IsOneWay\|CallbackContract" --include=*.cs "$REPO"` | source-reference | Duplex/callback contracts require a persistent connection (netTcp, WebSocket) — REST/HTTP request-response cannot host them without redesign |
| Transaction flow | `grep -rn "\[OperationBehavior(TransactionScopeRequired\|TransactionFlow(TransactionFlowOption" --include=*.cs "$REPO"` | source-reference | Flowed WS-AtomicTransaction has no REST/gRPC equivalent; forces either a redesign of the transactional boundary or keep-on-legacy |
| MSMQ integration | `grep -rl "netMsmqBinding" web.config* app.config*` **and** `grep -rn "MessageQueue\b" --include=*.cs "$REPO"` | config-reference / source-reference | Queued (`netMsmqBinding`) services are not request-response at all — treat as a messaging-workload migration (`workload-mechanisms.md`), not a synchronous-endpoint one |
| Client population | no deterministic file signature — record inventory: internal callers (same repo/solution, re-pointable), external callers with a known contact (coordinatable), external callers with no known contact or contract (uncontrollable) | manual/inventory (INFERENCE unless confirmed) | Drives §5 sequencing; "uncontrollable" callers force keep-on-legacy or facade, never a hard breaking cutover |

Client population is the one dimension with no grep signature — flag it explicitly as
**Assumed** until confirmed (epistemics.md §1) via config (client `app.config` endpoints checked
in elsewhere in the same solution = internal), API-gateway/WSDL-consumer logs, or direct
stakeholder input. Do not infer "external" or "internal" from binding choice alone.

## 2. Replacement options (Decision Register material — never a forced answer)

None of the rows below are a recommendation to migrate WCF to any specific target; they are the
options a `DEC-*` entry cites. WCF replacement is `ARCHITECTURAL_DECISION_REQUIRED` at minimum
per `migration-map.md`; escalate to `HUMAN_DECISION_REQUIRED` when client population includes
uncontrollable externals (§5).

### CoreWCF — practical support matrix

CoreWCF re-implements a subset of WCF server-side on modern .NET; it exists specifically to avoid
a client-breaking change. Coverage varies by binding/feature and by CoreWCF release — items marked
**spike** are verification points, not asserted facts (DESIGN-BRIEF §11: version-dependent
behavior is flagged, not guessed).

| Binding / feature | CoreWCF support | Confidence |
| --- | --- | --- |
| `basicHttpBinding` | Supported | high |
| `wsHttpBinding` (transport security) | Supported | high |
| `wsHttpBinding` (message security / WS-Security) | Partial — **spike**: confirm current CoreWCF release's WS-Security coverage against the endpoint's actual policy before committing | medium |
| `netTcpBinding` | Supported (CoreWCF added TCP transport) — **spike**: confirm version and feature parity (reliable sessions, transport security) match the legacy config | medium |
| `netNamedPipeBinding` | **Spike**: verify current support; historically absent in early CoreWCF | low |
| `netMsmqBinding` / queued delivery | **Spike**: verify current support; treat as unsupported until confirmed — plan the messaging-workload fallback (§1 MSMQ row) regardless | low |
| Duplex/callback contracts | **Spike**: verify current support and transport constraints | low |
| WS-AtomicTransaction flow | Not supported (no distributed-transaction propagation across the modern host) | high |
| WSDL generation (`?wsdl`) | Supported, contract-compatible with existing WSDL-driven clients | high |

CoreWCF's value proposition is specifically **zero client-visible contract change** for the
supported subset — it is the option to reach for when client population includes uncontrollable
externals (§5) and the binding/feature set is within its coverage. Where a legacy endpoint uses
an unsupported feature, CoreWCF is not viable for that endpoint regardless of client population.

### Other options

| Option | Best fit | Contract impact | Constraints |
| --- | --- | --- | --- |
| gRPC | Internal, controllable clients; contract-first teams already comfortable with Protobuf | Breaking — new contract, new client stubs required | Requires HTTP/2; not natively browser-callable without a proxy; strong fit for streaming (WCF duplex → gRPC streaming is a closer conceptual match than REST) |
| REST / minimal APIs | External clients, especially where a REST/OpenAPI contract is acceptable or already the target ecosystem | Breaking — new contract, but broadest client reach (any HTTP client, no special stack) | Needs explicit contract tests (§3) since there is no wire-level compatibility guarantee the way CoreWCF offers |
| Keep-on-legacy until clients migrate (strangler) | Any endpoint where client migration cannot be forced or sequenced yet | None — legacy endpoint stays live, unchanged | Requires the legacy host to remain runnable indefinitely (or until the last client migrates) — an explicit Retirement Plan item still tracks it, just with a longer/open timeline (DESIGN-BRIEF §6) |

A single service often needs a **mixed** answer per operation or per client segment (e.g. CoreWCF
for the legacy desktop client that cannot change, REST for a new mobile client) — record it as
one Decision Register entry per endpoint, not one per solution.

## 3. Contract-preservation strategy

The migration boundary is a **contract test**, not the implementation. Both the legacy endpoint
and its replacement (CoreWCF host, gRPC service, REST endpoint, or the unchanged legacy itself)
must satisfy the same contract before either side is considered validated (DESIGN-BRIEF §3
"contract" testing level).

Contract dimensions to pin, per operation:

| Dimension | What to capture | Note |
| --- | --- | --- |
| Request shape | Field set, types, required/optional, ordering where the wire format is order-sensitive | Derive from the `[OperationContract]`/`[WebMethod]` signature plus any `[DataContract]`/`[XmlSerializable]` types it references |
| Response shape | Same, for the success path | Compare business fields only — envelope/framing differences (SOAP envelope vs JSON body) are expected and not a contract violation by themselves |
| Status / outcome signaling | HTTP status code (REST), gRPC status code, or SOAP fault vs success | See SOAP fault mapping below — this is the dimension most likely to silently change meaning |
| Faults / errors | Every documented `[FaultContract]` (WCF) or documented exception-to-SOAP-fault mapping (ASMX has none, see §4) | Each fault must map to a specific, tested target-side error, not a generic 500 |
| Side effects | DB writes, queue messages published, downstream calls made | Compare business-level side effects only, per DESIGN-BRIEF §3 — never raw DB rows |

Use **consumer-driven contract tests** where the client population is known and coordinatable
(§1's "internal" or "external with known contact" rows) — the actual client's request/response
expectations become the pinned fixture. Where the client is uncontrollable or unknown, pin the
contract from the **legacy service's own observed behavior** (the behavioral oracle, DESIGN-BRIEF
§2.3) instead — golden-master fixtures captured the same way as `testing-recipes.md` recipes,
stored as `fixtures/<capability>/{input.json, database.sql, expected.json}`.

### SOAP fault → problem-details mapping

Moving off SOAP means every `[FaultContract]` needs an explicit target-side mapping decision —
this is not mechanical, because SOAP faults and HTTP problem-details (RFC 9457) are structured
differently (fault code/detail vs status/type/title/detail):

- Enumerate every distinct fault contract and every place a generic `FaultException` is thrown
  without a typed `[FaultContract]` (`grep -rn "throw new FaultException" --include=*.cs "$REPO"`,
  source-reference, high confidence) — untyped faults are a gap to close during migration, not
  something to carry forward silently.
- For REST targets: propose one `problem-details` `type`/`title` per distinct fault, with the
  original fault's structured detail fields preserved in `problem-details`' `extensions`. Record
  this mapping table as part of the capability's Migration Slice, not invented ad hoc by the
  implementer.
- For gRPC targets: map to `google.rpc.Status` with a typed detail message per fault, following
  the same one-to-one enumeration.
- The mapping itself is not architecturally significant enough to force a Decision Register entry
  on its own, but a fault whose semantics are ambiguous (e.g. a fault that legacy callers treat as
  a retryable condition vs a terminal one, undocumented) is an **Unknown** — spike it before
  committing the mapping, don't guess retry semantics (DESIGN-BRIEF §11).

## 4. ASMX-specific path

ASMX has a simpler replacement path than WCF because its feature surface is a strict subset —
no bindings, no WS-* security stack, no duplex/callback, no transaction flow (`migration-map.md`:
ASMX is always **replace**, never incremental). Two ASMX-specific concerns still need explicit
handling:

- **SoapHeader-based auth.** Legacy ASMX commonly carries credentials/tokens in a custom
  `SoapHeader` (`grep -rn "SoapHeader\b" --include=*.cs "$REPO"`, source-reference, high
  confidence — check both the header class declaration and its use on the `[WebMethod]`). This
  has no REST/gRPC equivalent; it must be re-expressed as a standard mechanism (bearer token,
  API key header, mTLS) as part of the replacement, which is itself a client-visible contract
  change — treat it as one of the "request shape" dimensions in §3, not an implementation detail.
- **WSDL-consumer impact.** Any client that generated a proxy from the `.asmx?wsdl` endpoint
  (`Add Web Reference`/`wsdl.exe`-generated) breaks on replacement regardless of target, because
  ASMX has no coexistence mechanism. Before cutover, confirm the full WSDL-consumer list (§1
  client population) — an unlisted consumer discovered post-cutover is a rollback trigger, not a
  bug to patch forward.

## 5. Client migration sequencing

1. **Inventory every client** (§1) before any endpoint work starts — this gates the Decision
   Register entry, since the option set (§2) depends on it.
2. **Internal, controllable clients**: migrate client and server together as one unit; no
   coexistence window needed, no contract-test pinning beyond normal integration tests.
3. **External, coordinatable clients**: strangler-in-place — stand up the replacement behind
   contract tests pinned to that client's actual usage (§3, consumer-driven), notify/coordinate
   a migration window, decommission the legacy endpoint only after the specific client confirms
   cutover. Track each such client as its own Retirement Plan sub-item (DESIGN-BRIEF §6).
4. **External, uncontrollable clients** (no contact, unknown identity, or contractually
   frozen integration): do not attempt a breaking cutover. Options, in order of preference:
   - CoreWCF (§2) if the binding/feature set is within its coverage — zero client-visible change.
   - An **adapter/facade retained indefinitely**: the legacy wire contract stays live (either the
     actual legacy process, or a thin translation shim in front of the new implementation) for as
     long as any uncontrollable client may still call it. This is a deliberate, permanent-until-
     evidence-says-otherwise decision, not a temporary shortcut — record it as such in the
     Migration Slice, and do not schedule its Retirement Plan item until usage telemetry (access
     logs, WSDL-consumer records) shows zero calls over an explicitly agreed observation window.
5. Only after every identified client (§1) is off the legacy endpoint — including facade-fronted
   ones confirmed via telemetry — does the endpoint's Retirement Plan item (switch → observe →
   disable → remove references → delete, DESIGN-BRIEF §6) proceed to `disable`.

An endpoint with any client in the "uncontrollable" bucket cannot legitimately close its
Retirement Plan item on a fixed schedule — the wave/milestone scheduling for that item's
`disable`/`remove` steps should be sequenced as usage-gated, not date-gated, and the scheduler
receives that as an explicit constraint rather than an assumed removal date.
