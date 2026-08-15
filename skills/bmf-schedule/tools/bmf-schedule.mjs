#!/usr/bin/env node
/**
 * bmf-schedule.mjs — BMF deterministic migration scheduler.
 *
 * The LLM supplies work decomposition, dependencies, and three-point estimates.
 * This tool alone produces wave assignment validation, dates, slack, critical
 * path, Mermaid Gantt charts, and a capability burn-up. LLMs never invent dates.
 *
 * Usage:
 *   node bmf-schedule.mjs <model-dir> [options]
 *
 * <model-dir> must contain:
 *   backlog.json        items per backlog-item.schema.json
 *   dependencies.json   edges per dependency.schema.json
 *   waves.json          waves per wave.schema.json
 *   capacity.json       optional: { "role": slots, ... }
 *
 * Options:
 *   --mode <m>        unlimited-capacity | resource-constrained (default: both are computed;
 *                     schedule.json carries the mode picked here, default resource-constrained
 *                     when capacity.json exists, else unlimited-capacity)
 *   --scenario <s>    label recorded in the output (e.g. balanced)
 *   --start <date>    program start date YYYY-MM-DD (default 2026-01-05, a Monday)
 *   --out <dir>       output directory (default <model-dir>/../08-planning)
 *   --check           validate only; no outputs
 *
 * Exit codes: 0 ok, 1 validation errors, 2 usage/IO error.
 *
 * Node >= 18, zero dependencies.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";

// ---------------------------------------------------------------- CLI parsing

function parseArgs(argv) {
  const args = { mode: null, scenario: null, start: "2026-01-05", out: null, check: false, dir: null };
  const rest = [];
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--mode") args.mode = argv[++i];
    else if (a === "--scenario") args.scenario = argv[++i];
    else if (a === "--start") args.start = argv[++i];
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--check") args.check = true;
    else rest.push(a);
  }
  args.dir = rest[0];
  return args;
}

function usageExit(msg) {
  if (msg) console.error(`error: ${msg}`);
  console.error("usage: node bmf-schedule.mjs <model-dir> [--mode m] [--scenario s] [--start YYYY-MM-DD] [--out dir] [--check]");
  process.exit(2);
}

function loadJson(path, optional = false) {
  if (!existsSync(path)) {
    if (optional) return null;
    usageExit(`missing required file: ${path}`);
  }
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    usageExit(`invalid JSON in ${path}: ${e.message}`);
  }
}

// ------------------------------------------------------------------ utilities

const diag = [];
function error(code, message, items = []) { diag.push({ level: "error", code, message, items }); }
function warning(code, message, items = []) { diag.push({ level: "warning", code, message, items }); }
function info(code, message, items = []) { diag.push({ level: "info", code, message, items }); }

function parseDays(s) {
  if (s == null) return null;
  const m = /^([0-9]+(?:\.[0-9]+)?)d$/.exec(String(s));
  return m ? parseFloat(m[1]) : null;
}

/** PERT expected duration from a three-point estimate; falls back sensibly. */
function expectedDuration(item) {
  const d = item.duration || {};
  const o = parseDays(d.optimistic), l = parseDays(d.likely), p = parseDays(d.pessimistic);
  if (o != null && l != null && p != null) return (o + 4 * l + p) / 6;
  if (l != null) return l;
  if (o != null && p != null) return (o + p) / 2;
  return 1; // default for undurationed schedulable items; reported below
}

/** Working-day offset -> ISO date, skipping weekends. day 0 = start date. */
function dayToDate(startISO, day) {
  const d = new Date(`${startISO}T00:00:00Z`);
  let remaining = Math.round(day);
  while (remaining > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) remaining--;
  }
  // If start itself is a weekend, roll forward.
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// ------------------------------------------------------------------- loading

const args = parseArgs(process.argv);
if (!args.dir) usageExit("model-dir is required");
const modelDir = resolve(args.dir);
const backlog = loadJson(join(modelDir, "backlog.json"));
const deps = loadJson(join(modelDir, "dependencies.json"));
const waves = loadJson(join(modelDir, "waves.json"));
const capacity = loadJson(join(modelDir, "capacity.json"), true);

const items = Array.isArray(backlog) ? backlog : backlog.items;
const edges = Array.isArray(deps) ? deps : deps.edges;
const waveList = Array.isArray(waves) ? waves : waves.waves;
if (!Array.isArray(items) || !Array.isArray(edges) || !Array.isArray(waveList)) {
  usageExit("backlog.json, dependencies.json, waves.json must each be an array or hold {items|edges|waves}");
}

// ------------------------------------------------------------ model indexing

const byId = new Map();
for (const it of items) {
  if (!it.id || !it.kind || !it.title) error("SCHEMA", `backlog item missing id/kind/title: ${JSON.stringify(it).slice(0, 80)}`);
  else if (byId.has(it.id)) error("SCHEMA", `duplicate backlog id ${it.id}`);
  else byId.set(it.id, it);
}

const waveById = new Map();
for (const w of waveList) {
  if (!w.id || w.sequence == null || !Array.isArray(w.epics)) error("SCHEMA", `wave missing id/sequence/epics: ${JSON.stringify(w).slice(0, 80)}`);
  else waveById.set(w.id, w);
}
const orderedWaves = [...waveById.values()].sort((a, b) => a.sequence - b.sequence);

// epic -> wave (atomicity source of truth)
const epicWave = new Map();
for (const w of orderedWaves) {
  for (const e of w.epics) {
    if (epicWave.has(e)) error("EPIC_SPLIT", `epic ${e} appears in waves ${epicWave.get(e)} and ${w.id} — epics are atomic to one wave`, [e]);
    epicWave.set(e, w.id);
  }
}
for (const it of items) {
  if (it.kind === "epic") {
    if (it.wave && epicWave.has(it.id) && it.wave !== epicWave.get(it.id))
      error("EPIC_SPLIT", `epic ${it.id} declares wave ${it.wave} but waves.json assigns ${epicWave.get(it.id)}`, [it.id]);
    if (!epicWave.has(it.id)) {
      if (it.wave && waveById.has(it.wave)) epicWave.set(it.id, it.wave);
      else error("SCHEMA", `epic ${it.id} is not assigned to any wave`, [it.id]);
    }
  }
}

/** Resolve the epic ancestor of any item (task -> story -> epic). */
function epicOf(id, seen = new Set()) {
  const it = byId.get(id);
  if (!it || seen.has(id)) return null;
  seen.add(id);
  if (it.kind === "epic") return it.id;
  if (it.parent) return epicOf(it.parent, seen);
  return null; // standalone spike/enabler without an epic
}

/** Resolve the wave of any item. Standalone items may carry their own wave. */
function waveOf(id) {
  const e = epicOf(id);
  if (e) return epicWave.get(e) ?? null;
  const it = byId.get(id);
  return it?.wave && waveById.has(it.wave) ? it.wave : null;
}

// Schedulable leaves = tasks, spikes, enablers. Epics/stories are rollups.
const leaves = items.filter((i) => ["task", "spike", "enabler"].includes(i.kind));
for (const l of leaves) {
  if (!l.duration) info("NO_ESTIMATE", `${l.id} has no duration; defaulting to 1d`, [l.id]);
  if (!waveOf(l.id)) error("SCHEMA", `${l.id} resolves to no wave (missing epic assignment?)`, [l.id]);
}

/** Expand a dependency on a container (epic/story) into its leaf tasks. */
const childrenOf = new Map();
for (const it of items) {
  if (it.parent) {
    if (!childrenOf.has(it.parent)) childrenOf.set(it.parent, []);
    childrenOf.get(it.parent).push(it.id);
  }
}
function leafSet(id, acc = new Set(), seen = new Set()) {
  if (seen.has(id)) return acc;
  seen.add(id);
  const it = byId.get(id);
  if (!it) return acc;
  if (["task", "spike", "enabler"].includes(it.kind)) { acc.add(id); return acc; }
  for (const c of childrenOf.get(id) ?? []) leafSet(c, acc, seen);
  return acc;
}

// -------------------------------------------------- dependency graph building

const BLOCKING_DEFAULT = { HARD: true, TECHNICAL: true, DATA: true, ENVIRONMENT: true, MILESTONE: true, DECISION: true, SOFT: false, ORDERING: false, BUSINESS: false, RELEASE: false };

const leafDeps = new Map(); // to -> Set(from)
for (const l of leaves) leafDeps.set(l.id, new Set());

for (const e of edges) {
  if (!e.from || !e.to || !e.type) { error("SCHEMA", `dependency edge missing from/to/type: ${JSON.stringify(e).slice(0, 80)}`); continue; }
  if (!byId.has(e.from)) { error("MISSING_DEP", `edge references unknown item ${e.from}`, [e.from]); continue; }
  if (!byId.has(e.to)) { error("MISSING_DEP", `edge references unknown item ${e.to}`, [e.to]); continue; }
  const blocking = e.blocking ?? (e.semantics === "PREFERRED_ORDER" ? false : BLOCKING_DEFAULT[e.type] ?? true);
  if (!blocking) continue;
  const fromLeaves = leafSet(e.from);
  const toLeaves = leafSet(e.to);
  for (const t of toLeaves) for (const f of fromLeaves) if (f !== t) leafDeps.get(t)?.add(f);
}
// Also expand inline depends_on on items.
for (const it of items) {
  for (const depId of it.depends_on ?? []) {
    if (!byId.has(depId)) { error("MISSING_DEP", `${it.id} depends on unknown item ${depId}`, [it.id, depId]); continue; }
    for (const t of leafSet(it.id)) for (const f of leafSet(depId)) if (f !== t) leafDeps.get(t)?.add(f);
  }
}

// --------------------------------------------------------------- validations

// 1. Forward-only invariant: wave(from) <= wave(to); same wave -> epic sequence order.
const waveSeq = (wid) => waveById.get(wid)?.sequence ?? -1;
const epicSeq = (eid) => byId.get(eid)?.sequence ?? 0;
for (const [to, fromSet] of leafDeps) {
  for (const from of fromSet) {
    const wf = waveOf(from), wt = waveOf(to);
    if (!wf || !wt) continue;
    if (waveSeq(wf) > waveSeq(wt)) {
      error("BACKWARD_DEP", `${to} (wave ${wt}) depends on ${from} (wave ${wf}) — dependency crosses waves backward`, [from, to]);
    } else if (wf === wt) {
      const ef = epicOf(from), et = epicOf(to);
      if (ef && et && ef !== et && epicSeq(ef) > epicSeq(et)) {
        error("BACKWARD_DEP", `${to} (epic ${et}) depends on ${from} (epic ${ef}) — higher-sequence epic cannot block a lower one in the same wave`, [from, to]);
      }
    }
  }
}

// 2. Cycles (DFS over leaf DAG).
{
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map([...leafDeps.keys()].map((k) => [k, WHITE]));
  const stack = [];
  const visit = (n) => {
    color.set(n, GRAY); stack.push(n);
    for (const m of leafDeps.get(n) ?? []) {
      if (!leafDeps.has(m)) continue;
      if (color.get(m) === GRAY) {
        const cyc = stack.slice(stack.indexOf(m)).concat(m);
        error("CYCLE", `dependency cycle: ${cyc.join(" → ")}`, cyc);
      } else if (color.get(m) === WHITE) visit(m);
    }
    stack.pop(); color.set(n, BLACK);
  };
  for (const n of leafDeps.keys()) if (color.get(n) === WHITE) visit(n);
}

// 3. Foundation-first: foundation waves precede capability waves; W-min must be foundation
//    when any foundation epics/items exist; a business epic must not sit in a foundation wave.
{
  const kinds = orderedWaves.map((w) => w.kind ?? "capability");
  let lastFoundation = -1, firstCapability = Infinity;
  orderedWaves.forEach((w, i) => {
    if ((w.kind ?? "capability") === "foundation") lastFoundation = Math.max(lastFoundation, w.sequence);
    else firstCapability = Math.min(firstCapability, w.sequence);
  });
  if (lastFoundation > -1 && firstCapability < lastFoundation) {
    error("FOUNDATION_ORDER", `capability wave (seq ${firstCapability}) precedes foundation wave (seq ${lastFoundation}) — shared/enterprise concerns migrate first`);
  }
  for (const it of items) {
    if (it.kind === "epic" && it.foundation === true) {
      const w = waveById.get(epicWave.get(it.id));
      if (w && (w.kind ?? "capability") !== "foundation")
        warning("FOUNDATION_ORDER", `foundation epic ${it.id} sits in non-foundation wave ${w.id}`, [it.id]);
    }
  }
  if (kinds.length && kinds[0] !== "foundation" && items.some((i) => i.foundation))
    warning("FOUNDATION_ORDER", `first wave ${orderedWaves[0].id} is not a foundation wave but foundation items exist`);
}

// 4. Same-wave epic dependency -> parallelism warning (valid, but question the wave grouping).
{
  const epicDeps = new Set();
  for (const [to, fromSet] of leafDeps) for (const from of fromSet) {
    const ef = epicOf(from), et = epicOf(to);
    if (ef && et && ef !== et && waveOf(from) === waveOf(to)) epicDeps.add(`${ef}→${et}`);
  }
  for (const pair of epicDeps) {
    const [a, b] = pair.split("→");
    warning("SAME_WAVE_EPIC_DEP", `epic ${b} depends on epic ${a} in the same wave — reduces parallelism; consider moving ${b} to a later wave unless there is a deliberate release reason`, [a, b]);
  }
}

const hasErrors = diag.some((d) => d.level === "error");
if (hasErrors) {
  for (const d of diag) console.error(`[${d.level.toUpperCase()}] ${d.code}: ${d.message}`);
  console.error(`\nvalidation failed with ${diag.filter((d) => d.level === "error").length} error(s).`);
  process.exit(1);
}

// ------------------------------------------------------------------ schedule

const dur = new Map(leaves.map((l) => [l.id, Math.max(0.5, expectedDuration(l))]));

/** Longest downstream path (for priority + critical path). Memoized. */
const downstream = new Map(); // id -> days of longest chain starting at id (inclusive)
const dependents = new Map(); // from -> Set(to)
for (const l of leaves) dependents.set(l.id, new Set());
for (const [to, fromSet] of leafDeps) for (const from of fromSet) dependents.get(from)?.add(to);
function downstreamLen(id, seen = new Set()) {
  if (downstream.has(id)) return downstream.get(id);
  if (seen.has(id)) return 0;
  seen.add(id);
  let best = 0;
  for (const d of dependents.get(id) ?? []) best = Math.max(best, downstreamLen(d, seen));
  const v = (dur.get(id) ?? 0) + best;
  downstream.set(id, v);
  return v;
}
leaves.forEach((l) => downstreamLen(l.id));

/**
 * Schedule leaves respecting: dependency finish <= start, wave barriers
 * (wave N+1 starts after wave N's end), and (in resource mode) role capacity.
 * Greedy list scheduling ordered by longest-downstream-path first.
 */
function schedule(mode) {
  const start = new Map(), end = new Map();
  const waveStart = new Map(), waveEnd = new Map();
  let barrier = 0;

  for (const w of orderedWaves) {
    const waveLeaves = leaves.filter((l) => waveOf(l.id) === w.id);
    if (!waveLeaves.length) { waveStart.set(w.id, barrier); waveEnd.set(w.id, barrier); continue; }
    waveStart.set(w.id, barrier);

    if (mode === "unlimited-capacity") {
      // Longest-path forward pass within the wave window.
      const memo = new Map();
      const est = (id) => {
        if (memo.has(id)) return memo.get(id);
        let s = barrier;
        for (const dep of leafDeps.get(id) ?? []) {
          // Cross-wave deps already finished before the barrier; same-wave deps chain here.
          s = Math.max(s, waveOf(dep) === w.id ? est(dep) + dur.get(dep) : barrier);
        }
        memo.set(id, s);
        return s;
      };
      for (const l of waveLeaves) { start.set(l.id, est(l.id)); end.set(l.id, est(l.id) + dur.get(l.id)); }
    } else {
      // Resource-constrained discrete simulation.
      const cap = { ...(capacity ?? {}) };
      const running = []; // {id, end, roles}
      const done = new Set();
      const pending = new Set(waveLeaves.map((l) => l.id));
      let t = barrier;
      const ready = () =>
        [...pending].filter((id) =>
          [...(leafDeps.get(id) ?? [])].every((d) => waveOf(d) !== w.id || done.has(d))
        ).sort((a, b) => downstream.get(b) - downstream.get(a));
      const rolesOf = (id) => byId.get(id).resources ?? [];
      const canRun = (id, inUse) => rolesOf(id).every((r) => cap[r] == null || (inUse[r] ?? 0) < cap[r]);
      while (pending.size || running.length) {
        // Finish whatever ends at/before t.
        running.sort((a, b) => a.end - b.end);
        while (running.length && running[0].end <= t + 1e-9) done.add(running.shift().id);
        const inUse = {};
        for (const r of running) for (const role of r.roles) inUse[role] = (inUse[role] ?? 0) + 1;
        let started = false;
        for (const id of ready()) {
          if (running.some((r) => r.id === id)) continue;
          if (canRun(id, inUse)) {
            start.set(id, t); end.set(id, t + dur.get(id));
            running.push({ id, end: t + dur.get(id), roles: rolesOf(id) });
            for (const role of rolesOf(id)) inUse[role] = (inUse[role] ?? 0) + 1;
            pending.delete(id);
            started = true;
          }
        }
        if (!started) {
          if (!running.length) {
            if (pending.size) { // genuine deadlock: shouldn't happen post-validation
              error("SCHEDULER", `no runnable task at t=${t} in ${w.id}; check capacity/dependencies`, [...pending]);
            }
            break;
          }
          // Advance to next completion.
          t = Math.min(...running.map((r) => r.end));
        }
      }
    }

    const wEnd = Math.max(...waveLeaves.map((l) => end.get(l.id) ?? barrier));
    waveEnd.set(w.id, wEnd);
    barrier = wEnd; // milestone barrier: next wave starts after this wave completes
  }

  // Backward pass for slack (within each wave window).
  const latest = new Map();
  for (const w of [...orderedWaves].reverse()) {
    const waveLeaves = leaves.filter((l) => waveOf(l.id) === w.id);
    const wEnd = waveEnd.get(w.id) ?? 0;
    const lst = (id) => {
      if (latest.has(id)) return latest.get(id);
      let l = wEnd - dur.get(id);
      for (const d of dependents.get(id) ?? []) {
        if (waveOf(d) === w.id) l = Math.min(l, lst(d) - dur.get(id));
      }
      latest.set(id, l);
      return l;
    };
    for (const l of waveLeaves) lst(l.id);
  }

  return { start, end, waveStart, waveEnd, latest };
}

const primaryMode = args.mode ?? (capacity ? "resource-constrained" : "unlimited-capacity");
const unlimited = schedule("unlimited-capacity");
const constrained = capacity ? schedule("resource-constrained") : null;
const S = primaryMode === "resource-constrained" && constrained ? constrained : unlimited;

// Critical path: zero-slack chain in the unlimited schedule (dependency-driven truth).
const slackOf = (id) => (unlimited.latest.get(id) ?? 0) - (unlimited.start.get(id) ?? 0);
const criticalIds = leaves.filter((l) => Math.abs(slackOf(l.id)) < 1e-6).map((l) => l.id);
// Order the path by start time.
criticalIds.sort((a, b) => (unlimited.start.get(a) ?? 0) - (unlimited.start.get(b) ?? 0));

// Avoidable serialization: in the primary schedule, a task starting later than its
// unlimited earliest start without resource cause (only detectable in unlimited mode input).
if (primaryMode === "resource-constrained" && constrained) {
  for (const l of leaves) {
    const delay = (constrained.start.get(l.id) ?? 0) - (unlimited.start.get(l.id) ?? 0);
    if (delay > 5) info("RESOURCE_DELAY", `${l.id} starts ${delay.toFixed(1)}d later than dependency-earliest due to capacity`, [l.id]);
  }
}

// --------------------------------------------------------------- outputs

const totalDuration = Math.max(0, ...orderedWaves.map((w) => S.waveEnd.get(w.id) ?? 0));
const out = {
  mode: primaryMode,
  scenario: args.scenario ?? undefined,
  generated_at: new Date().toISOString(),
  start_date: args.start,
  capacity: capacity ?? undefined,
  tasks: leaves.map((l) => ({
    id: l.id,
    start_day: Math.round((S.start.get(l.id) ?? 0) * 100) / 100,
    end_day: Math.round((S.end.get(l.id) ?? 0) * 100) / 100,
    duration_days: Math.round((dur.get(l.id) ?? 0) * 100) / 100,
    slack_days: Math.round(slackOf(l.id) * 100) / 100,
    on_critical_path: criticalIds.includes(l.id),
    wave: waveOf(l.id),
    epic: epicOf(l.id) ?? undefined,
  })),
  critical_path: criticalIds,
  total_duration_days: Math.round(totalDuration * 100) / 100,
  waves: orderedWaves.map((w) => ({
    id: w.id,
    start_day: Math.round((S.waveStart.get(w.id) ?? 0) * 100) / 100,
    end_day: Math.round((S.waveEnd.get(w.id) ?? 0) * 100) / 100,
    milestone_day: Math.round((S.waveEnd.get(w.id) ?? 0) * 100) / 100,
  })),
  diagnostics: diag,
};

for (const d of diag) console.error(`[${d.level.toUpperCase()}] ${d.code}: ${d.message}`);
console.log(`mode=${primaryMode} tasks=${leaves.length} waves=${orderedWaves.length} duration=${out.total_duration_days}d critical-path=${criticalIds.length} tasks`);

if (args.check) process.exit(0);

const outDir = resolve(args.out ?? join(modelDir, "..", "08-planning"));
mkdirSync(join(outDir, "gantt"), { recursive: true });
writeFileSync(join(outDir, "schedule.json"), JSON.stringify(out, null, 2));

// Executive Gantt: one bar per epic + milestone per wave.
{
  const lines = ["gantt", "    title Migration Program (executive)", "    dateFormat YYYY-MM-DD", "    axisFormat %b %Y", ""];
  for (const w of orderedWaves) {
    lines.push(`    section ${w.id} ${w.name ?? ""}`.trimEnd());
    for (const eid of w.epics) {
      const eLeaves = leaves.filter((l) => epicOf(l.id) === eid);
      if (!eLeaves.length) continue;
      const s = Math.min(...eLeaves.map((l) => S.start.get(l.id) ?? 0));
      const e = Math.max(...eLeaves.map((l) => S.end.get(l.id) ?? 0));
      const days = Math.max(1, Math.round(e - s));
      const label = (byId.get(eid)?.title ?? eid).replace(/[:#]/g, " ");
      lines.push(`    ${label} :${eid.toLowerCase()}, ${dayToDate(args.start, s)}, ${days}d`);
    }
    lines.push(`    Milestone ${w.milestone ?? w.id} :milestone, ${dayToDate(args.start, S.waveEnd.get(w.id) ?? 0)}, 0d`);
  }
  writeFileSync(join(outDir, "gantt", "executive.mmd"), lines.join("\n") + "\n");
}

// Engineering Gantt: one bar per task, sections per epic, critical path marked.
{
  const lines = ["gantt", "    title Migration Program (engineering)", "    dateFormat YYYY-MM-DD", "    axisFormat %d %b", ""];
  for (const w of orderedWaves) {
    for (const eid of w.epics) {
      const eLeaves = leaves.filter((l) => epicOf(l.id) === eid)
        .sort((a, b) => (S.start.get(a.id) ?? 0) - (S.start.get(b.id) ?? 0));
      if (!eLeaves.length) continue;
      lines.push(`    section ${eid}`);
      for (const l of eLeaves) {
        const s = S.start.get(l.id) ?? 0;
        const days = Math.max(1, Math.round(dur.get(l.id)));
        const crit = criticalIds.includes(l.id) ? "crit, " : "";
        const label = (l.title ?? l.id).replace(/[:#]/g, " ");
        lines.push(`    ${label} :${crit}${l.id.toLowerCase().replace(/\./g, "-")}, ${dayToDate(args.start, s)}, ${days}d`);
      }
    }
    lines.push(`    section ${w.id} barrier`);
    lines.push(`    Milestone ${w.milestone ?? w.id} :milestone, ${dayToDate(args.start, S.waveEnd.get(w.id) ?? 0)}, 0d`);
    lines.push("");
  }
  writeFileSync(join(outDir, "gantt", "engineering.mmd"), lines.join("\n") + "\n");
}

// Burn-up: capabilities completed per wave + legacy ownership remaining.
{
  const capsByWave = orderedWaves.map((w) => {
    const caps = new Set();
    for (const eid of w.epics) {
      const cap = byId.get(eid)?.capability;
      if (cap) caps.add(cap);
    }
    return { wave: w.id, capabilities: [...caps] };
  });
  const totalCaps = new Set(capsByWave.flatMap((x) => x.capabilities)).size || 1;
  let cum = 0;
  const rows = capsByWave.map(({ wave, capabilities }) => {
    cum += capabilities.length;
    const pct = Math.round((cum / totalCaps) * 100);
    return `| ${wave} | ${capabilities.length} | ${cum}/${totalCaps} | ${100 - pct}% |`;
  });
  writeFileSync(join(outDir, "gantt", "burnup.md"),
    ["# Capability burn-up", "", "| Wave | Capabilities migrated | Cumulative | Legacy ownership remaining |", "| --- | --- | --- | --- |", ...rows, ""].join("\n"));
}

console.log(`wrote ${join(outDir, "schedule.json")}`);
console.log(`wrote ${join(outDir, "gantt")}/executive.mmd, engineering.mmd, burnup.md`);
