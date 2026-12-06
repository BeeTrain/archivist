import { describe, expect, it } from "vitest";
import { appendLedger } from "../src/core/ledger.js";
import {
  MEMORY_STATE,
  allowMemory,
  denyMemory,
  freshMemory,
  loadMemoryPlatforms,
  loadMemoryState,
  memoryReminder,
  memoryStatusText,
  noMemory,
  pendingOf,
  projectId,
  reminderLine,
  renderItem,
  settleMarks,
  startClear,
  updateMemoryState,
  type PlatformMemory,
} from "../src/core/memory.js";
import type { Entry } from "../src/core/types.js";
import { entry, memoryIo } from "./helpers.js";

const project = "github.com/beetrain/archivist";
const ts = "2026-10-23T10:00:00.000Z";
const later = "2026-10-23T12:00:00.000Z";

const gotcha = entry({
  id: "gk-1",
  type: "gotcha",
  title: "Mod code has no Node types",
  content: "Typecheck it with `tsc -p tsconfig.mod.json`",
  rationale: "the mods runtime has no Node",
  scope: { paths: ["src/adapters/**"] },
  created: ts,
  updated: ts,
});
const command = entry({ id: "cmd-1", type: "command", title: "Full check", content: "`npm run check`", created: ts, updated: ts });
const retired: Entry = { ...gotcha, status: "deprecated" };
const ledger = (...entries: Entry[]) => new Map(entries.map((e) => [e.id, e]));
const yes = (over: Partial<PlatformMemory> = {}): PlatformMemory => ({ ...freshMemory(), consent: "yes", memory: "openviking", ...over });
const lists = (entries: Map<string, Entry>, state: PlatformMemory, extra: { stale?: Set<string>; retry?: boolean } = {}) =>
  pendingOf({ entries, stale: extra.stale ?? new Set(), state, project, retry: extra.retry });
const settle = (state: PlatformMemory, entries: Map<string, Entry>, verb: "done" | "skip", ...marks: string[]) => settleMarks({ state, entries, marks, verb });

describe("projectId", () => {
  it.each([
    ["git@github.com:BeeTrain/archivist.git", "github.com/beetrain/archivist"],
    ["https://github.com/BeeTrain/archivist.git", "github.com/beetrain/archivist"],
    ["ssh://git@git.example.com:2222/team/app", "git.example.com/team/app"],
    ["https://user:s3cret@gitlab.example.com:8443/group/sub/repo.git", "gitlab.example.com/group/sub/repo"],
  ])("names %s as %s", (remote, id) => {
    expect(projectId(remote, "/work/x")).toBe(id);
  });

  it("falls back to the folder name without a remote", () => {
    expect(projectId(undefined, "/Users/me/My Project")).toBe("local/my-project");
  });
});

describe("an item in memory", () => {
  it("states the fact on its own and signs it with project, id and last change", () => {
    expect(renderItem(gotcha, project)).toBe(
      [
        "# Mod code has no Node types",
        "",
        "Gotcha: Typecheck it with `tsc -p tsconfig.mod.json`",
        "Why: the mods runtime has no Node",
        "Where: src/adapters/**",
        "",
        "Project: github.com/beetrain/archivist · Archivist gk-1 · updated 2026-10-23T10:00:00.000Z",
        "",
      ].join("\n"),
    );
  });

  it("keeps a procedure's steps on their own lines and a decision's ADR number", () => {
    const procedure = entry({ id: "proc-1", type: "procedure", title: "Release", content: "1. npm run check\n2. npm version minor", created: ts, updated: ts });
    const decision = entry({ id: "dec-1", type: "decision", title: "Docs in Russian", content: "Write user docs in Russian.", adr: 7, created: ts, updated: ts });
    expect(renderItem(procedure, project)).toContain("Procedure:\n1. npm run check\n2. npm version minor\n");
    expect(renderItem(decision, project)).toContain("Project: github.com/beetrain/archivist · Archivist dec-1 · ADR-0007 · updated 2026-10-23T10:00:00.000Z");
  });
});

describe("what waits for memory", () => {
  it("hands out a count and no text before consent", () => {
    expect(lists(ledger(gotcha, command), freshMemory())).toMatchObject({ consent: "unasked", save: [], remove: [], waiting: 2, more: 2 });
  });

  it("hands out an entry with its mark, key, signature and text once allowed", () => {
    const [item] = lists(ledger(gotcha), yes()).save;
    expect(item).toEqual({ mark: `gk-1@${ts}`, key: `archivist/${project}/gk-1`, signature: `Project: ${project} · Archivist gk-1 ·`, title: gotcha.title, text: renderItem(gotcha, project) });
    expect(item!.text.trimEnd().split("\n").at(-1)!.startsWith(item!.signature)).toBe(true);
  });

  it("leaves out what was sent and brings back what changed since", () => {
    expect(lists(ledger(gotcha), yes({ sent: { "gk-1": ts } })).waiting).toBe(0);
    expect(lists(ledger({ ...gotcha, updated: later }), yes({ sent: { "gk-1": ts } })).save[0]!.mark).toBe(`gk-1@${later}`);
  });

  it("asks to remove what the ledger retired, by key, signature and title only", () => {
    expect(lists(ledger(retired), yes({ sent: { "gk-1": ts } })).remove).toEqual([
      { mark: "gk-1@removed", key: `archivist/${project}/gk-1`, signature: `Project: ${project} · Archivist gk-1 ·`, title: gotcha.title },
    ]);
  });

  it("leaves alone a sent entry this ledger does not know", () => {
    expect(lists(ledger(command), yes({ sent: { "other-1": ts, "cmd-1": ts } }))).toMatchObject({ remove: [], waiting: 0 });
  });

  it("skips an entry whose evidence is gone", () => {
    expect(lists(ledger(gotcha, command), yes(), { stale: new Set(["gk-1"]) }).save.map((s) => s.mark)).toEqual([`cmd-1@${ts}`]);
  });

  it("cuts a batch at twenty, removals first", () => {
    const many = Array.from({ length: 25 }, (_, i) => entry({ id: `cmd-${i}`, type: "command", title: `C${i}`, content: "`x`", created: ts, updated: ts }));
    const r = lists(ledger(retired, ...many), yes({ sent: { "gk-1": ts } }));
    expect([r.remove.length, r.save.length, r.waiting, r.more]).toEqual([1, 19, 26, 6]);
  });

  it("keeps a deferred entry out until it changes or a retry asks", () => {
    const state = yes({ deferred: { "gk-1": ts } });
    expect(lists(ledger(gotcha), state)).toMatchObject({ save: [], waiting: 0, deferred: 1 });
    expect(lists(ledger(gotcha), state, { retry: true }).save).toHaveLength(1);
    expect(lists(ledger({ ...gotcha, updated: later }), state).save).toHaveLength(1);
  });
});

describe("marks", () => {
  it("records a save and a removal that were done", () => {
    const r = settle(yes({ sent: { "gk-1": ts } }), ledger(retired, command), "done", "gk-1@removed", `cmd-1@${ts}`);
    expect(r.state.sent).toEqual({ "cmd-1": ts });
    expect(r.rejected).toEqual([]);
  });

  it("rejects a save mark for a version that changed since", () => {
    const r = settle(yes(), ledger({ ...gotcha, updated: later }), "done", `gk-1@${ts}`);
    expect(r).toMatchObject({ accepted: [], rejected: [{ mark: `gk-1@${ts}`, reason: "changed since it was handed out" }] });
    expect(r.state.sent).toEqual({});
  });

  it("defers what the memory tool cannot do", () => {
    const r = settle(yes({ sent: { "gk-1": ts } }), ledger(retired, command), "skip", "gk-1@removed", `cmd-1@${ts}`);
    expect(r.state.sent).toEqual({ "gk-1": ts });
    expect(r.state.deferred).toEqual({ "gk-1": "removed", "cmd-1": ts });
  });

  it("judges every mark on its own", () => {
    const r = settle(yes(), ledger(gotcha), "done", "nonsense", "ghost-9@removed", `gk-1@${ts}`, `gk-1@${ts}`);
    expect(r.accepted).toEqual([`gk-1@${ts}`, `gk-1@${ts}`]);
    expect(r.rejected.map((x) => x.reason)).toEqual(["not a mark from archivist memory pending", "not waiting for removal"]);
    expect(r.state.sent).toEqual({ "gk-1": ts });
  });

  it("takes no save mark before consent", () => {
    expect(settle(freshMemory(), ledger(gotcha), "done", `gk-1@${ts}`).rejected[0]!.reason).toBe("memory is not allowed here");
  });

  it("does not remove a sent entry that is still in force", () => {
    const r = settle(yes({ sent: { "gk-1": ts, "other-1": ts } }), ledger(gotcha), "done", "gk-1@removed", "other-1@removed");
    expect(r.rejected.map((x) => x.reason)).toEqual(["not waiting for removal", "not waiting for removal"]);
    expect(r.state.sent).toEqual({ "gk-1": ts, "other-1": ts });
  });

  it("leaves the state it was given untouched", () => {
    const state = yes();
    settle(state, ledger(gotcha), "done", `gk-1@${ts}`);
    expect(state.sent).toEqual({});
  });
});

describe("consent", () => {
  it("treats a name that differs only by case or spaces as the same memory", () => {
    expect(allowMemory(yes({ sent: { "gk-1": ts } }), " OpenViking ")).toMatchObject({ consent: "yes", memory: "OpenViking", sent: { "gk-1": ts } });
  });

  it("forgets what it sent when the memory changes", () => {
    const state = allowMemory(yes({ sent: { "gk-1": ts }, deferred: { "cmd-1": ts } }), "mem0");
    expect([state.memory, state.sent, state.deferred]).toEqual(["mem0", {}, {}]);
  });

  it("keeps what was sent after a no or a none", () => {
    expect(denyMemory(yes({ sent: { "gk-1": ts } }))).toMatchObject({ consent: "no", sent: { "gk-1": ts } });
    expect(noMemory(yes({ sent: { "gk-1": ts } }))).toMatchObject({ consent: "none", sent: { "gk-1": ts } });
  });

  it("clears in batches, without text, until nothing is left", () => {
    const clearing = startClear(yes({ sent: { "gk-1": ts, "cmd-1": ts }, deferred: { "gk-1": "removed" } }));
    expect([clearing.consent, clearing.clearing, clearing.deferred]).toEqual(["no", true, {}]);
    const batch = lists(ledger(gotcha, command), clearing);
    expect(batch.save).toEqual([]);
    expect(batch.remove.map((r) => r.mark)).toEqual(["cmd-1@removed", "gk-1@removed"]);
    const done = settle(clearing, ledger(gotcha, command), "done", "cmd-1@removed");
    expect([done.state.sent, done.state.clearing]).toEqual([{ "gk-1": ts }, true]);
    const skipped = settle(done.state, ledger(gotcha, command), "skip", "gk-1@removed");
    expect([skipped.state.sent, skipped.state.clearing]).toEqual([{}, false]);
  });

  it("names an entry this ledger does not know by its id while clearing", () => {
    expect(lists(ledger(), startClear(yes({ sent: { "other-1": ts } }))).remove).toEqual([
      { mark: "other-1@removed", key: `archivist/${project}/other-1`, signature: `Project: ${project} · Archivist other-1 ·`, title: "other-1" },
    ]);
  });

  it("stops a clear when the memory is allowed again, and keeps the rest tracked", () => {
    const state = allowMemory(startClear(yes({ sent: { "gk-1": ts } })), "openviking");
    expect(state).toMatchObject({ consent: "yes", clearing: false, sent: { "gk-1": ts } });
  });

  it("has nothing to clear when nothing was sent", () => {
    expect(startClear(yes())).toMatchObject({ consent: "no", clearing: false });
  });
});

describe("the state file", () => {
  it("keeps each platform's block apart", async () => {
    const io = memoryIo();
    await updateMemoryState({ ...io, target: "codex" }, (s) => allowMemory(s, "openviking"));
    await updateMemoryState({ ...io, target: "claude" }, noMemory);
    expect((await loadMemoryState({ ...io, target: "codex" })).consent).toBe("yes");
    expect(Object.keys(await loadMemoryPlatforms(io)).sort()).toEqual(["claude", "codex"]);
  });

  it.each(["not json", "{}", "null", '{"v":1,"platforms":{"claude":{"consent":"yes"}}}', '{"v":1,"platforms":{"claude":{"consent":"maybe","sent":[1],"deferred":"x"}}}'])(
    "reads %s without failing",
    async (text) => {
      const state = await loadMemoryState(memoryIo({ [MEMORY_STATE]: text }));
      expect([state.sent, state.deferred]).toEqual([{}, {}]);
      expect(["unasked", "yes"]).toContain(state.consent);
    },
  );

  it("writes a sound file over a broken one", async () => {
    const io = memoryIo({ [MEMORY_STATE]: "not json" });
    await updateMemoryState(io, (s) => allowMemory(s, "openviking"));
    expect(JSON.parse(io.files.get(MEMORY_STATE)!)).toEqual({ v: 1, platforms: { claude: { consent: "yes", memory: "openviking", sent: {}, deferred: {}, clearing: false } } });
  });

  it("takes the main checkout's state when this copy has none, and writes nothing while reading", async () => {
    const io = memoryIo();
    const seed = async () => JSON.stringify({ v: 1, platforms: { claude: yes({ sent: { "gk-1": ts } }) } });
    expect(await loadMemoryState(io, seed)).toMatchObject({ consent: "yes", sent: { "gk-1": ts } });
    expect(io.files.size).toBe(0);
    await updateMemoryState(io, denyMemory, seed);
    expect(await loadMemoryState(io, async () => undefined)).toMatchObject({ consent: "no", sent: { "gk-1": ts } });
  });

  it("does not ask the main checkout once this copy has its own state", async () => {
    const io = memoryIo();
    await updateMemoryState(io, noMemory);
    const seed = async () => {
      throw new Error("asked");
    };
    expect((await loadMemoryState(io, seed)).consent).toBe("none");
  });
});

describe("the reminder", () => {
  it.each([
    ["yes", 3, "command", "Archivist memory: 3 entries are waiting. Run the Archivist memory skill to carry them to the memory connected to this agent."],
    ["unasked", 1, "command", "Archivist memory: 1 entry is waiting. Run the Archivist memory skill to carry it to the memory connected to this agent."],
    ["unasked", 3, "start", undefined],
    ["no", 3, "command", undefined],
    ["none", 3, "command", undefined],
    ["yes", 0, "start", undefined],
  ] as const)("%s, %i waiting, at %s", (consent, waiting, at, line) => {
    expect(reminderLine(consent, waiting, at)).toBe(line);
  });

  it("says nothing when the project switched carry-over off", async () => {
    const io = memoryIo({ ".archivist/config.json": '{"memory":{"enabled":false}}' });
    await appendLedger(io, [{ v: 1, ts, op: "add", entry: gotcha }]);
    expect(await memoryReminder(io, "command")).toBeUndefined();
  });

  it("counts what waits for the platform that asks", async () => {
    const io = memoryIo();
    await appendLedger(io, [{ v: 1, ts, op: "add", entry: gotcha }]);
    expect(await memoryReminder(io, "command")).toContain("1 entry is waiting");
    await updateMemoryState(io, noMemory);
    expect(await memoryReminder(io, "command")).toBeUndefined();
  });
});

describe("status", () => {
  it("says where the project stands and what an earlier version left behind", async () => {
    const io = memoryIo({ ".archivist/.local/memory-openviking.json": "{}" });
    await appendLedger(io, [
      { v: 1, ts, op: "add", entry: gotcha },
      { v: 1, ts, op: "add", entry: command },
    ]);
    await updateMemoryState(io, (s) => ({ ...allowMemory(s, "openviking"), sent: { "gk-1": ts } }));
    expect((await memoryStatusText({ io, project })).split("\n")).toEqual([
      "Memory carry-over: on",
      `Platform: claude · keys archivist/${project}/<id>`,
      'Consent: yes, memory "openviking"',
      "In memory: 1 · waiting: 1 · to remove: 0 · deferred: 0",
      "Earlier versions of Archivist wrote entries to openviking directly: they may still be there, and this version does not track them.",
    ]);
  });

  it("says what stays in memory after a no", async () => {
    const io = memoryIo();
    await updateMemoryState(io, (s) => denyMemory({ ...allowMemory(s, "openviking"), sent: { "gk-1": ts } }));
    const text = await memoryStatusText({ io, project });
    expect(text).toContain("Consent: no");
    expect(text).toContain('1 entries stay in "openviking": the Archivist memory skill with clear removes them.');
  });

  it("says why carry-over is off and how far a clear got", async () => {
    const io = memoryIo({ ".archivist/config.json": '{"memory":{"enabled":false}}' });
    await updateMemoryState(io, (s) => startClear({ ...allowMemory(s, "openviking"), sent: { "gk-1": ts } }));
    const text = await memoryStatusText({ io, project });
    expect(text).toContain("Memory carry-over: off (memory carry-over is off for this project (memory.enabled: false in .archivist/config.json))");
    expect(text).toContain("Clearing: 1 left to remove. Run the Archivist memory skill with clear to continue.");
  });
});
