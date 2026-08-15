# Milestone Transaction (MILESTONE)

The wave barrier. Sequential and transactional — unlike VALIDATE's parallel activities, exactly
one milestone decision is made per wave, under an exclusive lock
(`artifact-protocol.md` §6 rules 6, 9, 11). Only a final `CLOSED` state activates the next wave
(`DESIGN-BRIEF.md` §5, §7). Conforms to `milestone.schema.json`.

## 1. Precondition

VALIDATION gate for this wave exists with `status: PASS` or acknowledged `CONCERNS`
(`SKILL.md` step 3). If absent, do not open the transaction — report `RECOVERY` and recommend
`references/validation.md` first.

## 2. Milestone identity and storage

- Allocate the milestone ID centrally (`registry.allocate("MILESTONE")` → `M<seq>`,
  `artifact-protocol.md` §1); record it on the wave definition
  (`08-planning/waves/wave-<NN>.md`, `wave.schema.json` field `milestone`).
- Store the milestone record (the `milestone.schema.json` object itself) and the MILESTONE gate
  result together under `gates/`, since they are produced by the same transaction
  (`state-machine.md` §2.14):
  - `gates/M<seq>.json` — the milestone object (`id`, `wave`, `state`, `required_checks`,
    `check_results`, `decided_at`, `decided_by`).
  - `gates/WAVE-<NN>-MILESTONE-<seq>.json` — the `gate.schema.json` object,
    `gate: MILESTONE`, whose `evidence[]` references `gates/M<seq>.json` and the VALIDATION
    gate.
- Mirror the wave's `milestone`/`gate` fields into `.model/waves.json` after the transaction
  closes (§6) — never before, since the mirror must reflect only committed state.

## 3. Required checks for this wave

Start from the always-required core, then add conditionally-triggered checks — **not every
enum value in `milestone.schema.json` applies to every wave's milestone**; some (deployment/
retirement-flavored checks) belong to later, capability-scoped gates and are only pulled in here
when this wave's own stories carry that lifecycle stage to completion:

| Check | Included when |
| --- | --- |
| `all-epic-tasks-complete` | always |
| `automated-tests-passing` | always |
| `characterization-differential-passing` | always |
| `integration-tests-passing` | always |
| `rollback-procedure-validated` | always |
| `migration-validation-complete` | always (folds in deployment verification, §3.7 of `validation.md`) |
| `no-blocking-defects` | always |
| `data-reconciliation-complete` | any in-scope boundary has `database_objects` |
| `performance-validated` | any in-scope boundary triggered §3.4 of `validation.md` |
| `security-validated` | any in-scope boundary triggered §3.5 of `validation.md` |
| `observability-validated` | always (foundation waves establish it; later waves confirm the in-scope capabilities emit it) |
| `production-deployment-complete` | only if this wave's own stories reached `lifecycle_stage: switch` (i.e. this wave, not a deferred `bmf-cutover` pass, performs the ownership transfer — rare; the default is `bmf-cutover` runs after `CLOSED`) |
| `post-deployment-verification-complete` | paired with `production-deployment-complete` above |
| `legacy-functionality-retired-or-disabled` | only if this wave's own stories reached `lifecycle_stage: retire` |

Compute this set from `.model/backlog.json` (the wave's stories' `lifecycle_stage` values) and
the wave's boundary set — never hand-picked without an evidenced trigger. Write the resolved
list as `required_checks` on the milestone object before evaluating any check.

## 4. Evidence evaluation (before the lock — no LLM call may run inside the lock, rule 8)

For each `required_checks` entry, resolve its `status` from §5 of `validation.md`'s
`check_results` (already produced and persisted) plus, for any wave-local
switch/retire-lifecycle checks, the corresponding story's DoD checklist state in
`07-backlog/stories/STORY-*.md`. Populate `check_results[]` with `{check, status, evidence}` —
`evidence` cites the VALIDATION artifact ref or the specific story/DoD item. This step is pure
aggregation of already-produced facts; it does not re-run tests or invoke further analysis.

Determine the milestone `state` transition candidate:
- Every check `pass` → candidate `PASS`.
- Any check `fail` → candidate `FAIL`.
- Any check still `pending` → the transaction is not ready to close; hold at `VALIDATING` and
  report `RECOVERY` (`retry`, once the pending check's activity re-runs) rather than forcing a
  decision on incomplete evidence.

## 5. Human approval gate (`bmf_wave_milestones`)

- `mandatory` (default, `DESIGN-BRIEF.md` §14): even when every check is `pass`, the transition
  from `PASS` (candidate) to `CLOSED` requires an explicit human approval recorded as
  `decided_by` on the milestone object before the write in §6 proceeds. Surface the candidate
  decision, the full `check_results` table, and any acknowledged `CONCERNS` from the VALIDATION
  gate to the user in chat; wait for an explicit approval. This is the same posture as
  `RECOVERY`'s `escalate` action (`state-machine.md` §4) — do not proceed without a response.
  A `FAIL` candidate does not need human approval to record `FAIL → CLOSED`; the human is needed
  to authorize *advancing*, not to authorize stopping.
- `advisory`: the transition proceeds automatically on an all-`pass` candidate;
  `decided_by: "automated (bmf_wave_milestones=advisory)"` is still recorded for auditability.

## 6. Transactional write (exclusive lock, `artifact-protocol.md` §6 rules 6/9/12)

1. Acquire the exclusive lock at the **Wave** level (lowest sufficient level in the
   `Program → Wave → Epic → Story → Task → Artifact → Section` hierarchy,
   `artifact-protocol.md` §6) — `registry/locks/W<NN>.lock`, `{owner, acquired_at, expires_at}`.
   If a lock for this wave already exists and has not expired, do not force it — report
   `RECOVERY` (`retry` after the lease expires, or `escalate` if the lock looks abandoned beyond
   its `expires_at`).
2. Write `state: OPEN` if this is the transaction's first write for this wave, else read the
   existing milestone object to confirm it is still `OPEN`/`VALIDATING` (not already `CLOSED` —
   a second run must not reopen a closed milestone; report `RECOVERY escalate` if it is).
3. Write `state: VALIDATING` with the `required_checks`/`check_results` from §3–4.
4. Write the final `state: PASS` or `state: FAIL` per §4's candidate (post human-approval gate
   from §5 when applicable), with `decided_at` and `decided_by`.
5. Write `state: CLOSED` — the transaction always ends here regardless of `PASS`/`FAIL`
   (`DESIGN-BRIEF.md` §5).
6. Each of steps 2–5 is an atomic write (temp file → fsync → rename → registry update,
   `artifact-protocol.md` §6 rule 12) to `gates/M<seq>.json`.
7. Release the lock.
8. Only now update `.model/waves.json` (this wave's `milestone`/`gate` fields) and
   `manifest.json` (`state-machine.md` §3: `active_wave` advances only on `PASS`+`CLOSED`).

## 7. MILESTONE gate

Evaluate against `gate.schema.json`, `gate: MILESTONE`, mirroring the milestone object's final
`state`: `PASS` state → gate `PASS`; `FAIL` state → gate `FAIL`. Persist under
`gates/WAVE-<NN>-MILESTONE-<seq>.json` regardless of outcome (`guardrails.md` §8).

## 8. Transition routing

- `PASS` + `CLOSED` → report back to `bmf-orchestrator`: advance `manifest.json.active_wave` to
  the next wave in `.model/waves.json`, enter `WAVE_READY` for it (or route to `bmf-cutover` if
  this was the program's last wave, `state-machine.md` §2.14).
- `FAIL` + `CLOSED` → the transaction has ended, but the *program* enters `RECOVERY`
  (`status: recovery` in `manifest.json`); remediation tasks go back into this wave's backlog
  (typically as new tasks under the failing stories, not a whole-wave redo) and `IMPLEMENT`
  re-runs for just those tasks before `bmf-validate` is invoked again for this wave.
- Never let a later wave's `WAVE_READY` start before this milestone reaches `CLOSED`
  (`guardrails.md` §8) — this holds even if no functional dependency would otherwise block it.
