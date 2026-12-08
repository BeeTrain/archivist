import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { leftInMemory, memoryCommand } from "../src/cli/memory.js";
import { nodeIo, originRemote } from "../src/cli/node-io.js";
import type { Io } from "../src/core/io.js";
import { appendLedger } from "../src/core/ledger.js";
import { LOCK } from "../src/core/lock.js";
import { MEMORY_STATE } from "../src/core/memory.js";
import type { Entry } from "../src/core/types.js";
import { entry, memoryIo } from "./helpers.js";

const project = "github.com/beetrain/archivist";
const ts = "2026-10-23T10:00:00.000Z";
const gotcha = entry({ id: "gk-1", type: "gotcha", title: "Mod code has no Node types", content: "Typecheck it with `tsc -p tsconfig.mod.json`", created: ts, updated: ts });
const command = entry({ id: "cmd-1", type: "command", title: "Full check", content: "`npm run check`", created: ts, updated: ts });

const run = (io: Io, ...args: string[]) => memoryCommand(io, args, { project: async () => project });
const withLedger = async (...entries: Entry[]) => {
  const io = memoryIo();
  await appendLedger(io, entries.map((e) => ({ v: 1 as const, ts, op: "add" as const, entry: e })));
  return io;
};
const work = async (io: Io, ...flags: string[]) => JSON.parse((await run(io, "pending", "--json", ...(flags.includes("--memory") ? [] : ["--memory", "openviking"]), ...flags)).text);

describe("archivist memory", () => {
  it("answers and creates nothing in a project Archivist has not touched", async () => {
    const io = memoryIo();
    expect(await run(io)).toMatchObject({ code: 0, text: expect.stringContaining("Consent: not asked") });
    expect((await run(io, "status")).code).toBe(0);
    expect(await work(io)).toMatchObject({ enabled: true, consent: "unasked", save: [], remove: [], waiting: 0 });
    expect((await run(io, "pending")).code).toBe(0);
    expect(io.files.size).toBe(0);
  });

  it("gives no entry text until the human said yes", async () => {
    const io = await withLedger(gotcha, command);
    expect((await run(io, "pending", "--json", "--memory", "openviking")).text).not.toContain("tsc -p tsconfig.mod.json");
    expect((await run(io, "pending")).text).not.toContain("gk-1");
    expect((await run(io, "allow", "--memory", "openviking")).text).toBe('Allowed: project knowledge goes to "openviking".');
    const handed = await work(io);
    expect(handed.save.map((s: { key: string }) => s.key)).toEqual([`archivist/${project}/cmd-1`, `archivist/${project}/gk-1`]);
    expect(handed.save[1].text).toContain("tsc -p tsconfig.mod.json");
    const metadata = JSON.parse((await run(io, "pending", "--json")).text);
    expect(metadata).toMatchObject({ consent: "yes", memory: "openviking", waiting: 2, save: [], remove: [] });
    expect((await work(io, "--memory", "different")).save).toEqual([]);
    expect((await work(io, "--memory", "OpenViking")).save).toEqual([]);
  });

  it("lists the work for a person without the entry text", async () => {
    const io = await withLedger(gotcha, { ...command, status: "deprecated" });
    await run(io, "allow", "--memory", "openviking");
    await io.write(MEMORY_STATE, JSON.stringify({ v: 1, platforms: { claude: { consent: "yes", memory: "openviking", sent: { "cmd-1": ts }, deferred: {} } } }));
    const text = (await run(io, "pending", "--memory", "openviking")).text;
    expect(text.split("\n")).toEqual([
      'Consent: yes, memory "openviking"',
      "Remove (1):",
      expect.stringMatching(/^  cmd-1@removed@[^ ]+ archivist\/github\.com\/beetrain\/archivist\/cmd-1$/),
      "Save (1):",
      expect.stringMatching(/^  gk-1@[^ ]+ archivist\/github\.com\/beetrain\/archivist\/gk-1 — Mod code has no Node types$/),
      "0 more wait; 0 deferred",
    ]);
  });

  it("marks work done and stops handing it out", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    expect(await run(io, "done", (await work(io)).save[0].mark)).toEqual({ text: "done: 1", code: 0 });
    expect((await work(io)).waiting).toBe(0);
  });

  it("fails when every mark is refused, and says why", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const valid = (await work(io)).save[0].mark as string;
    const bad = valid.replace(ts, "bad-version");
    expect(await run(io, "done", bad)).toEqual({ text: `done: 0\n  · ${bad}: mark was not issued or has already been settled`, code: 1 });
    expect(await run(io, "done", bad, valid)).toEqual({ text: `done: 1\n  · ${bad}: mark was not issued or has already been settled`, code: 0 });
    expect((await run(io, "skip")).code).toBe(2);
  });

  it("answers a switched-off project with the reason and empty lists", async () => {
    const io = await withLedger(gotcha);
    await io.write(".archivist/config.json", '{"memory":{"enabled":false}}');
    await run(io, "allow", "--memory", "openviking");
    expect(await work(io)).toMatchObject({
      enabled: false,
      reason: "memory carry-over is off for this project (memory.enabled: false in .archivist/config.json)",
      consent: "yes",
      save: [],
      remove: [],
      waiting: 0,
      more: 0,
    });
    expect((await run(io, "pending")).text).toBe("memory carry-over is off for this project (memory.enabled: false in .archivist/config.json)");
  });

  it("brings deferred work back with --retry", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    expect(await run(io, "skip", (await work(io)).save[0].mark)).toEqual({ text: "skipped: 1", code: 0 });
    expect(await work(io)).toMatchObject({ waiting: 0, deferred: 1 });
    expect((await work(io, "--retry")).save).toHaveLength(1);
  });

  it("says what stops being tracked when the memory changes", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", (await work(io)).save[0].mark);
    expect((await run(io, "allow", "--memory", "mem0")).text).toBe('Allowed: project knowledge goes to "mem0". 1 entries recorded for "openviking" are no longer tracked.');
  });

  it("rejects a receipt from a different memory or platform and after consent is renewed", async () => {
    const io = await withLedger(gotcha);
    const other = { ...io, target: "codex" as const };
    await run(io, "allow", "--memory", "openviking");
    await run(other, "allow", "--memory", "openviking");
    const mark = (await work(io)).save[0].mark;
    expect(await run(other, "done", mark)).toMatchObject({ code: 1 });
    await run(io, "allow", "--memory", "mem0");
    expect(await run(io, "done", mark)).toMatchObject({ code: 1 });
    expect((await work(io, "--memory", "mem0")).save).toHaveLength(1);
    await run(io, "allow", "--memory", "openviking");
    expect(await run(io, "done", mark)).toMatchObject({ code: 1 });
    expect((await work(io)).save).toHaveLength(1);
    const freshMark = (await work(io)).save[0].mark;
    await run(io, "deny");
    await run(io, "allow", "--memory", "openviking");
    expect(await run(io, "done", freshMark)).toMatchObject({ code: 1 });
  });

  it("checks the ledger under the lock and tracks a saved copy that was retired in the meantime", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const mark = (await work(io)).save[0].mark;
    const locked = { ...io, mutex: {
      async claim(path: string) {
        expect(path).toBe(LOCK);
        await appendLedger(io, [{ v: 1, ts: "2026-10-22T10:00:00.000Z", op: "deprecate", id: gotcha.id, reason: "Retired" }]);
        return true;
      },
      age: async () => undefined,
      release: async () => {},
      sleep: async () => {},
    } };
    expect(await run(locked, "done", mark)).toMatchObject({ code: 1, text: expect.stringContaining("changed since it was handed out") });
    expect((await work(io)).remove).toEqual([{ mark: expect.any(String), key: `archivist/${project}/gk-1`, signature: `Project: ${project} · Archivist gk-1 ·`, versions: [ts] }]);
  });

  it("keeps using the original keys for cleanup and picks up a new project after clearing", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", (await work(io)).save[0].mark);
    const renamed = (...args: string[]) => memoryCommand(io, args, { project: async () => "renamed/app" });
    await renamed("allow", "--memory", "openviking");
    expect((await renamed("status")).text).toContain(`archivist/${project}/<id>`);
    await renamed("clear");
    expect((await work(io, "--memory", "different")).remove).toEqual([]);
    const [item] = JSON.parse((await renamed("pending", "--json", "--memory", "openviking")).text).remove;
    expect(item.key).toBe(`archivist/${project}/gk-1`);
    expect(item).not.toHaveProperty("title");
    await renamed("done", item.mark);
    await renamed("allow", "--memory", "openviking");
    const [fresh] = JSON.parse((await renamed("pending", "--json", "--memory", "openviking")).text).save;
    expect(fresh.key).toBe("archivist/renamed/app/gk-1");
  });

  it("keeps a failed removal in the cleanup inventory", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", (await work(io)).save[0].mark);
    await run(io, "clear");
    const mark = (await work(io)).remove[0].mark;
    expect((await run(io, "skip", mark)).code).toBe(0);
    expect(await work(io)).toMatchObject({ clearing: true, remove: [], deferred: 1 });
    expect((await run(io, "status")).text).toContain("In memory: 1");
    await run(io, "clear");
    expect((await work(io)).remove).toHaveLength(1);
  });

  it.each(["deny", "clear"])("keeps a save confirmed after %s available for cleanup", async (verb) => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const mark = (await work(io)).save[0].mark;
    await run(io, verb);
    expect(await run(io, "done", mark)).toMatchObject({ code: 1, text: expect.stringContaining("recorded the completed external operation") });
    expect((await work(io)).save).toEqual([]);
    if (verb === "deny") await run(io, "clear");
    const [item] = (await work(io)).remove;
    expect(item.key).toBe(`archivist/${project}/gk-1`);
    await run(io, "done", item.mark);
    expect(await work(io)).toMatchObject({ save: [], remove: [], more: 0 });
  });

  it("queues the save again if cleanup finished externally after consent was renewed", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", (await work(io)).save[0].mark);
    await run(io, "clear");
    const mark = (await work(io)).remove[0].mark;
    await run(io, "allow", "--memory", "openviking");
    expect(await run(io, "done", mark)).toMatchObject({ code: 1, text: expect.stringContaining("recorded the completed external operation") });
    expect((await work(io)).save).toHaveLength(1);
  });

  it("includes a possibly saved copy in cleanup when its receipt was lost", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const mark = (await work(io)).save[0].mark;
    await run(io, "clear");
    const [item] = (await work(io)).remove;
    expect(item).toMatchObject({ key: `archivist/${project}/gk-1`, versions: [ts] });
    await run(io, "done", item.mark);
    expect((await work(io)).remove).toHaveLength(0);
    expect((await run(io, "done", mark)).text).toContain("recorded the completed external operation");
    expect((await work(io)).remove[0].key).toBe(item.key);
  });

  it("does not process a completed removal again after a later save", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const oldSave = (await work(io)).save[0].mark;
    await run(io, "done", oldSave);
    await run(io, "clear");
    const oldRemove = (await work(io)).remove[0].mark;
    await run(io, "done", oldRemove);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", (await work(io)).save[0].mark);
    for (const mark of [oldSave, oldRemove]) {
      expect(await run(io, "done", mark)).toMatchObject({ code: 1, text: expect.stringContaining("already been settled") });
    }
    await run(io, "clear");
    expect((await work(io)).remove).toHaveLength(1);
  });

  it("keeps receipts independent when one agent skips and another completes the same save", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const first = (await work(io)).save[0].mark;
    const second = (await work(io)).save[0].mark;
    expect(first).not.toBe(second);
    expect((await run(io, "skip", first)).code).toBe(0);
    expect((await run(io, "done", second)).code).toBe(0);
    expect(await work(io)).toMatchObject({ save: [], deferred: 0 });
    await run(io, "clear");
    expect((await work(io)).remove[0].versions).toEqual([ts]);
  });

  it("requires a fresh deletion check after a concurrent save of the same version", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const save = (await work(io)).save[0].mark;
    await run(io, "clear");
    const earlierRemoval = (await work(io)).remove[0].mark;
    expect((await run(io, "done", save)).text).toContain("recorded the completed external operation");
    expect((await run(io, "done", earlierRemoval)).text).toContain("a save overlapped this removal");
    expect((await work(io)).remove[0].mark).not.toBe(earlierRemoval);
  });

  it("rechecks an overlapping removal acknowledged after normal transfers resume", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const first = (await work(io)).save[0].mark;
    const second = (await work(io)).save[0].mark;
    await run(io, "done", first);
    await run(io, "clear");
    const removal = (await work(io)).remove[0].mark;
    await run(io, "done", second);
    await run(io, "allow", "--memory", "openviking");
    expect((await run(io, "done", removal)).text).toContain("a save overlapped this removal");
    expect(JSON.parse((await run(io, "pending", "--json")).text).waiting).toBe(1);
    await run(io, "clear");
    expect((await work(io)).remove[0].versions).toEqual([ts]);
  });

  it.each([false, true])("rechecks overlapping versions and keeps both available for cleanup (reverse acknowledgments: %s)", async (reverse) => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const first = (await work(io)).save[0].mark;
    const latest = "2026-10-25T10:00:00.000Z";
    await appendLedger(io, [{ v: 1, ts: latest, op: "update", id: gotcha.id, patch: { content: "Use a newer check" } }]);
    const second = (await work(io)).save[0].mark;
    for (const mark of (reverse ? [second, first] : [first, second])) await run(io, "done", mark);
    expect(JSON.parse((await run(io, "pending", "--json")).text).waiting).toBe(1);
    await run(io, "clear");
    const [item] = (await work(io)).remove;
    expect(item.versions).toEqual([ts, latest]);
  });

  it("rechecks an overlapping save previously checked by cleanup", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const first = (await work(io)).save[0].mark;
    await run(io, "clear");
    await run(io, "done", (await work(io)).remove[0].mark);
    await run(io, "allow", "--memory", "openviking");
    const latest = "2026-10-25T10:00:00.000Z";
    await appendLedger(io, [{ v: 1, ts: latest, op: "update", id: gotcha.id, patch: { content: "Use a newer check" } }]);
    const second = (await work(io)).save[0].mark;
    await run(io, "done", first);
    await run(io, "done", second);
    expect(JSON.parse((await run(io, "pending", "--json")).text).waiting).toBe(1);
    await run(io, "clear");
    expect((await work(io)).remove[0].versions).toEqual([ts, latest]);
  });

  it("keeps a newly saved version tracked after a late acknowledgment for the older version", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", (await work(io)).save[0].mark);
    await run(io, "clear");
    const previous = (await work(io)).remove[0].mark;
    await run(io, "allow", "--memory", "openviking");
    const latest = "2026-10-25T10:00:00.000Z";
    await appendLedger(io, [{ v: 1, ts: latest, op: "update", id: gotcha.id, patch: { content: "Use a newer check" } }]);
    await run(io, "done", (await work(io)).save[0].mark);
    expect((await run(io, "done", previous)).text).toContain("recorded the completed external operation");
    expect((await work(io)).save).toEqual([]);
    await run(io, "clear");
    expect((await work(io)).remove[0].versions).toEqual([latest]);
  });

  it("records a no and a none", async () => {
    const io = await withLedger(gotcha);
    expect(await run(io, "deny")).toEqual({ text: "Recorded: project knowledge is not saved to the agent's memory.", code: 0 });
    expect((await work(io)).consent).toBe("no");
    expect(await run(io, "none")).toEqual({ text: "Recorded: no memory is connected to this agent.", code: 0 });
    expect((await work(io)).consent).toBe("none");
  });

  it("clears in batches and ends on its own", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", (await work(io)).save[0].mark);
    expect((await run(io, "clear")).text).toBe("Clearing started: 1 entries to check in \"openviking\". Use archivist memory pending --memory <name>.");
    expect(await work(io)).toMatchObject({ consent: "no", clearing: true, save: [], remove: [{ key: `archivist/${project}/gk-1` }] });
    await run(io, "done", (await work(io)).remove[0].mark);
    expect(await work(io)).toMatchObject({ clearing: false, remove: [] });
    expect((await run(io, "clear")).text).toBe("Nothing to clear: no saved or issued entries are tracked.");
  });

  it("still lists what a clear must remove in a project that switched carry-over off", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", (await work(io)).save[0].mark);
    await io.write(".archivist/config.json", '{"memory":{"enabled":false}}');
    await run(io, "clear");
    expect(await work(io)).toMatchObject({ enabled: false, clearing: true, save: [], remove: [{ key: `archivist/${project}/gk-1` }] });
    expect((await run(io, "pending", "--memory", "openviking")).text).toContain("gk-1@removed@");
    await run(io, "done", (await work(io)).remove[0].mark);
    expect(await work(io)).toMatchObject({ clearing: false, remove: [] });
  });

  it("refuses allow without a name and unknown subcommands", async () => {
    const io = memoryIo();
    expect(await run(io, "allow")).toEqual({ text: "allow needs --memory <name>: the memory as the agent sees it", code: 2 });
    expect((await run(io, "allow", "--memory", "  ")).code).toBe(2);
    expect((await run(io, "allow", "--memory")).code).toBe(2);
    expect(await run(io, "sync")).toEqual({
      text: "Usage: archivist memory [status|pending [--memory <name>] [--json] [--retry]|done <mark…>|skip <mark…>|allow --memory <name>|deny|none|clear]",
      code: 2,
    });
    expect(io.files.size).toBe(0);
  });
});

describe("the memory skill", () => {
  const skills = ["plugin/skills/memory", "plugin-codex/skills/memory", "plugin-opencode/skills/memory", "plugin-antigravity/skills/archivist-memory"];

  it.each(skills)("%s names every field the command hands out for an item", async (skill) => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    const [item] = (await work(io)).save;
    const text = await readFile(join(skill, "SKILL.md"), "utf8");
    expect(Object.keys(item).filter((field) => field !== "title" && !text.includes(`\`${field}\``))).toEqual([]);
  });

  it.each(skills)("%s goes on with a clear in a project that switched carry-over off", async (skill) => {
    expect(await readFile(join(skill, "SKILL.md"), "utf8")).toContain("If `enabled` is false and `clearing` is false,");
  });
});

describe("what uninstall says about memory", () => {
  const platforms = { codex: { consent: "yes" as const, memory: "openviking", sent: { "gk-1": ts }, deferred: {} }, claude: { consent: "none" as const, sent: {}, deferred: {} } };

  it("points at the skill while the books are kept", () => {
    expect(leftInMemory(platforms, project, false)).toEqual(['1 entries stay in "openviking" (codex): the Archivist memory skill with clear removes them.']);
  });

  it("says the books are gone after a purge", () => {
    expect(leftInMemory(platforms, project, true)).toEqual([
      `1 entries stay in "openviking" (codex) and are no longer tracked: remove the items whose key starts with archivist/${project}/ there by hand.`,
    ]);
  });
});

describe("memory in separate checkouts", () => {
  it("keeps receipts for the same checkout usable through a symbolic link", async () => {
    const root = await mkdtemp(join(tmpdir(), "archivist-memory-binding-"));
    try {
      const actual = join(root, "actual");
      const alias = join(root, "alias");
      await mkdir(actual);
      await symlink(actual, alias, "dir");
      const primary = nodeIo(actual, "codex");
      await appendLedger(primary, [{ v: 1, ts, op: "add", entry: gotcha }]);
      await run(primary, "allow", "--memory", "openviking");
      const [item] = (await work(nodeIo(alias, "codex"))).save;
      expect((await run(primary, "done", item.mark)).code).toBe(0);
      expect((await work(primary)).save).toEqual([]);
      expect((await stat(join(actual, MEMORY_STATE))).mode & 0o777).toBe(0o600);
      expect((await readdir(join(actual, ".archivist/.local"))).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keeps consent and sent state local to each worktree", async () => {
    const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { stdio: "ignore" });
    const dir = await realpath(await mkdtemp(join(tmpdir(), "archivist-memory-worktree-")));
    try {
      const main = join(dir, "main");
      const tree = join(dir, "tree");
      await mkdir(main);
      git(main, "init", "-q");
      git(main, "commit", "-q", "--allow-empty", "-m", "start");
      git(main, "worktree", "add", "-q", tree);
      git(main, "remote", "add", "origin", "https://example.com/team/app.git");
      expect(originRemote(tree)).toBe("https://example.com/team/app.git");
      const primary = nodeIo(main);
      const linked = nodeIo(tree);
      await appendLedger(primary, [{ v: 1, ts, op: "add", entry: gotcha }]);
      await appendLedger(linked, [{ v: 1, ts, op: "add", entry: gotcha }]);
      await run(primary, "allow", "--memory", "openviking");
      await run(primary, "done", (await work(primary)).save[0].mark);
      expect(await work(linked)).toMatchObject({ consent: "unasked", waiting: 1, save: [], remove: [] });
      expect((await run(linked, "clear")).text).toBe("Nothing to clear: no saved or issued entries are tracked.");
      expect((await run(primary, "status")).text).toContain("In memory: 1");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
