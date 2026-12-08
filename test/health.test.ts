import { describe, expect, it } from "vitest";
import { analyzeSegment } from "../src/analyzer/pipeline.js";
import { PATHS, type Llm } from "../src/core/io.js";
import { appendLedger, loadState } from "../src/core/ledger.js";
import { gcReport, healthText } from "../src/core/maintenance.js";
import { MEMORY_STATE } from "../src/core/memory.js";
import { ANALYSES, BASELINE, METRICS, loadAnalyses } from "../src/core/metrics.js";
import { USAGE } from "../src/core/usage.js";
import { config, entry, memoryIo, segment } from "./helpers.js";

const now = new Date("2026-10-22T12:00:00.000Z");
const day = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const jsonl = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
const add = (e: ReturnType<typeof entry>) => ({ v: 1 as const, ts: e.created, op: "add" as const, entry: e });

describe("health", () => {
  it("says there is nothing to do when the project is fine", async () => {
    const io = memoryIo({ "package.json": "{}" });
    await appendLedger(io, [add(entry({ id: "cmd-a", type: "command", title: "Tests", content: "`npm test`", evidence: [{ file: "package.json" }], created: day(30) }))]);
    io.files.set(USAGE, JSON.stringify({ "cmd-a": { seen: 0, used: 3, helpful: 1, harmful: 0 } }));
    io.files.set(BASELINE, JSON.stringify({ createdAt: day(30), before: day(30), sessions: 1, summary: { tasks: 5, medians: {} } }));
    io.files.set(METRICS, jsonl([1, 2, 3].map((d) => ({ ts: day(d), source: "live", toolCalls: 8 }))));
    io.files.set(ANALYSES, jsonl([{ ts: day(1), outcome: "done", applied: 1, proposals: 0, dropped: 1, tokens: 9000 }, { ts: day(2), outcome: "skipped", applied: 0, proposals: 0, dropped: 0, tokens: 0 }]));
    const text = await healthText(io, (await loadState(io)).entries, config(), now, { log: [], spentToday: 4000 });
    expect(text).toContain("- 3 tasks seen; 2 analysed: 1 fully, 1 skipped as trivial");
    expect(text).toContain("- recorded 1 entries, proposed 0; analysis cost 9k weighted tokens (today 4k of 3000k)");
    expect(text).toContain("- 1 of 1 met in a task");
    expect(text).toContain("- Nothing: Archivist is doing fine here.");
  });

  it("names each problem and what to do about it", async () => {
    const io = memoryIo({ "package.json": "{}" });
    const old = (id: string, title: string, evidence = "package.json") =>
      entry({ id, type: "gotcha", title, content: `${title}: a distinct fact number ${id}`, evidence: [{ file: evidence }], created: day(20) });
    await appendLedger(io, [old("gk-1", "Alpha"), old("gk-2", "Beta"), old("gk-3", "Gamma"), old("gk-4", "Gone", "src/removed.ts")].map(add));
    io.files.set(`${PATHS.proposals}/p-0.json`, JSON.stringify({ ts: day(1), op: { op: "add", type: "decision", title: "Stream CSV", content: "Stream exports", rationale: "1 GB", confidence: 0.7 } }));
    io.files.set(METRICS, jsonl([10, 6, 5, 4, 3, 2, 1].map((d) => ({ ts: day(d), source: "live", toolCalls: 9 }))));
    io.files.set(USAGE, JSON.stringify({ "gk-4": { seen: 2, used: 0, helpful: 0, harmful: 0 } }));
    io.files.set(ANALYSES, jsonl(Array.from({ length: 6 }, (_, i) => ({ ts: day(i + 1), outcome: "done", applied: 0, proposals: 0, dropped: 2, tokens: 5000, ...(i === 0 ? { error: "curate: api-error" } : {}) }))));
    const log = [`${day(1)} seg x: failed: boom`, `${day(2)} seg y: postponed: five_hour rate limit at 95%`, `${day(9)} seg z: failed: too old to count`];
    const text = await healthText(io, (await loadState(io)).entries, config(), now, { log });
    expect(text).toContain("- review queue: 1 (1 decisions or removals wait for you)");
    expect(text).toContain("- problems: 1 analyses with model errors, 1 failed, 1 postponed");
    expect(text).toContain("- never met, older than a week: `gk-1` Alpha; `gk-2` Beta; `gk-3` Gamma");
    expect(text).toContain("- `gk-4` is stale: every file it cites is gone");
    const todo = text.split("## What to do\n")[1]!;
    expect(todo).toContain("/archivist:triage: 1 proposals, 1 of them need your yes or no");
    expect(todo).toContain("/archivist log: some analyses failed");
    expect(todo).toContain("1 stale entries");
    expect(todo).toContain("3 entries never met in a week");
    expect(todo).toContain("nothing recorded in a week of tasks");
    expect(todo).toContain("no baseline yet");
  });
});

describe("memory in health", () => {
  const stamp = day(3);
  const fact = (id: string) => entry({ id, type: "command", title: `Fact ${id}`, content: `\`run ${id}\``, evidence: [{ file: "package.json" }], created: stamp, updated: stamp });
  const project = async (platforms?: object, rulesFiles = true) => {
    const io = memoryIo({ "package.json": "{}" });
    await appendLedger(io, [fact("cmd-a"), fact("cmd-b")].map(add));
    if (platforms) io.files.set(MEMORY_STATE, JSON.stringify({ v: 1, platforms }));
    const cfg = config();
    return healthText(io, (await loadState(io)).entries, { ...cfg, rules: { ...cfg.rules, files: rulesFiles } }, now, {});
  };

  it("shows each platform's memory and what waits for the skill", async () => {
    const text = await project({ codex: { consent: "yes", memory: "openviking", sent: { "cmd-a": stamp }, deferred: {} }, claude: { consent: "none", sent: {}, deferred: {} } });
    expect(text).toContain('## Memory\n- claude: consent no memory connected, 0 in memory, 2 waiting, 0 to remove, 0 deferred\n- codex: consent yes ("openviking"), 1 in memory, 1 waiting, 0 to remove, 0 deferred');
    expect(text.split("## What to do\n")[1]).toContain("the Archivist memory skill: 1 entries wait to reach the agent's memory");
  });

  it("has no memory section before any agent was asked", async () => {
    const text = await project();
    expect(text).not.toContain("## Memory");
    expect(text).not.toContain("memory skill");
  });

  it("warns when rule files are off and no memory holds the entries", async () => {
    const todo = (await project({ codex: { consent: "yes", memory: "openviking", sent: {}, deferred: {} } }, false)).split("## What to do\n")[1]!;
    expect(todo).toContain("rule files are off and no agent memory has received the entries: no agent sees them (run the Archivist memory skill, or set rules.files to true)");
    expect((await project({ codex: { consent: "yes", memory: "openviking", sent: { "cmd-a": stamp }, deferred: {} } }, false)).split("## What to do\n")[1]).not.toContain("rule files are off");
  });
});

describe("unused entries in a copy that may not have watched them being used", () => {
  const old = (id: string, title: string) =>
    entry({ id, type: "gotcha", title, content: `${title}: a distinct fact number ${id}`, evidence: [{ file: "package.json" }], created: day(90), updated: day(90) });
  const project = async (usage: object | undefined, firstTask?: number) => {
    const io = memoryIo({ "package.json": "{}" });
    await appendLedger(io, [old("gk-1", "Alpha"), old("gk-2", "Beta"), old("gk-3", "Gamma")].map(add));
    if (firstTask) io.files.set(METRICS, jsonl([firstTask, 1].map((d) => ({ ts: day(d), source: "live", toolCalls: 9 }))));
    if (usage) io.files.set(USAGE, JSON.stringify(usage));
    return { io, entries: (await loadState(io)).entries };
  };
  const gc = (p: Awaited<ReturnType<typeof project>>, o: { apply?: boolean; force?: boolean }) =>
    gcReport(p.io, p.entries, config(), { days: 60, now, apply: false, force: false, ...o });
  const judged = { "gk-1": { seen: 4, used: 1, helpful: 1, harmful: 0, lastUsed: day(5) } };

  it("gc retires nothing and says why when no task here loaded a rule file or judged an entry", async () => {
    const r = await gc(await project({ "cmd-x": { seen: 0, used: 5, helpful: 0, harmful: 0, lastUsed: day(2) } }, 80), { apply: true });
    expect(r).toMatchObject({ retire: [], refused: true });
    expect(r.text).toContain("no task in this copy loaded an entry's rule file or judged an entry");
    expect(r.text).toContain("3 entries show no sign of use in 60 days");
    expect(r.text).toContain("--apply --force");
    expect(r.text).not.toContain("`gk-1`");
  });

  it("gc does not judge a longer period than this copy has measured tasks for", async () => {
    const r = await gc(await project(judged, 20), { apply: true });
    expect(r).toMatchObject({ retire: [], refused: true });
    expect(r.text).toContain("this copy has measured tasks for 20 days only, fewer than 60");
  });

  it("gc refuses to infer absence of use from an old observation followed by silence", async () => {
    const p = await project(judged, 80);
    p.io.files.set(METRICS, jsonl([{ ts: day(80), source: "live", toolCalls: 9 }]));
    const result = await gc(p, { apply: true });
    expect(result).toMatchObject({ retire: [], refused: true });
    expect(result.text).toContain("no recent tasks");
  });

  it("gc keeps an entry when its rule was loaded recently", async () => {
    const p = await project({ ...judged, "gk-2": { seen: 1, used: 0, helpful: 0, harmful: 0, lastSeen: day(2) } }, 80);
    const result = await gc(p, { apply: true });
    expect(result.retire.map((entry) => entry.id)).toEqual(["gk-3"]);
  });

  it("gc says so when this copy has measured no task at all", async () => {
    const r = await gc(await project(undefined), {});
    expect(r).toMatchObject({ retire: [], refused: false });
    expect(r.text).toContain("no task has been measured in this copy yet");
    expect(r.text).not.toContain("Run with --apply");
  });

  it("gc retires them anyway with --force", async () => {
    const r = await gc(await project(undefined), { apply: true, force: true });
    expect(r.refused).toBe(false);
    expect(r.retire.map((e) => e.id)).toEqual(["gk-1", "gk-2", "gk-3"]);
  });

  it("gc judges once this copy has watched the whole period and seen entries in use", async () => {
    const listed = await gc(await project(judged, 80), {});
    expect(listed.text).toContain("  `gk-2` [gotcha] Beta");
    expect(listed.text).toContain("2 entries unused for 60 days. Run with --apply to retire them");
    expect(listed.retire).toEqual([]);
    const r = await gc(await project(judged, 80), { apply: true });
    expect(r.refused).toBe(false);
    expect(r.retire.map((e) => e.id)).toEqual(["gk-2", "gk-3"]);
  });

  it("health does not send the user to gc when this copy cannot tell", async () => {
    const p = await project(undefined, 3);
    const text = await healthText(p.io, p.entries, config(), now);
    expect(text).toContain("- 3 entries older than a week never met here, which proves little: this copy has measured tasks for 3 days only, fewer than 7");
    expect(text).not.toContain("never met, older than a week:");
    expect(text).not.toContain("archivist gc");
  });

  it("health still names entries never met once this copy can tell", async () => {
    const p = await project(judged, 10);
    const text = await healthText(p.io, p.entries, config(), now);
    expect(text).toContain("- never met, older than a week: `gk-2` Beta; `gk-3` Gamma");
    expect(text).not.toContain("proves little");
  });
});

describe("analysis journal", () => {
  it("records trivial and full analyses with their outcome and cost", async () => {
    const io = memoryIo();
    const llm: Llm = {
      async complete() {
        return { ok: true, text: '{"summary":"","ops":[{"op":"add","type":"gotcha","title":"Flaky login test","content":"Retry the login e2e test once before failing","confidence":0.9}]}', usage: { input: 2000, output: 300 } };
      },
    };
    await analyzeSegment({ io, llm, config: config(), segment: segment([{ tool: "Read", target: "a", ok: true }]), now });
    await analyzeSegment({ io, llm, config: config(), segment: { ...segment([{ tool: "Edit", target: "src/a.ts", ok: true }]), id: "seg2" }, now });
    expect(await loadAnalyses(io)).toEqual([
      { ts: now.toISOString(), segment: "seg1", outcome: "skipped", applied: 0, proposals: 0, dropped: 0, tokens: 0 },
      { ts: now.toISOString(), segment: "seg2", outcome: "done", applied: 1, proposals: 0, dropped: 0, tokens: 2300 },
    ]);
  });
});
