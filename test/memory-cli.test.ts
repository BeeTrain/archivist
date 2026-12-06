import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { leftInMemory, memoryCommand } from "../src/cli/memory.js";
import { memorySeed, originRemote } from "../src/cli/node-io.js";
import type { Io } from "../src/core/io.js";
import { appendLedger } from "../src/core/ledger.js";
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
const work = async (io: Io, ...flags: string[]) => JSON.parse((await run(io, "pending", "--json", ...flags)).text);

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
    expect((await run(io, "pending", "--json")).text).not.toContain("tsc -p tsconfig.mod.json");
    expect((await run(io, "pending")).text).not.toContain("gk-1");
    expect((await run(io, "allow", "--memory", "openviking")).text).toBe('Allowed: project knowledge goes to "openviking".');
    const handed = await work(io);
    expect(handed.save.map((s: { mark: string }) => s.mark)).toEqual([`cmd-1@${ts}`, `gk-1@${ts}`]);
    expect(handed.save[1].text).toContain("tsc -p tsconfig.mod.json");
  });

  it("lists the work for a person without the entry text", async () => {
    const io = await withLedger(gotcha, { ...command, status: "deprecated" });
    await run(io, "allow", "--memory", "openviking");
    await io.write(MEMORY_STATE, JSON.stringify({ v: 1, platforms: { claude: { consent: "yes", memory: "openviking", sent: { "cmd-1": ts }, deferred: {} } } }));
    expect((await run(io, "pending")).text).toBe(
      [
        'Consent: yes, memory "openviking"',
        "Remove (1):",
        `  cmd-1@removed archivist/${project}/cmd-1 — Full check`,
        "Save (1):",
        `  gk-1@${ts} archivist/${project}/gk-1 — Mod code has no Node types`,
        "0 more wait; 0 deferred",
      ].join("\n"),
    );
  });

  it("marks work done and stops handing it out", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    expect(await run(io, "done", `gk-1@${ts}`)).toEqual({ text: "done: 1", code: 0 });
    expect((await work(io)).waiting).toBe(0);
  });

  it("fails when every mark is refused, and says why", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    expect(await run(io, "done", "gk-1@1999")).toEqual({ text: "done: 0\n  · gk-1@1999: changed since it was handed out", code: 1 });
    expect(await run(io, "done", "gk-1@1999", `gk-1@${ts}`)).toEqual({ text: "done: 1\n  · gk-1@1999: changed since it was handed out", code: 0 });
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
    expect(await run(io, "skip", `gk-1@${ts}`)).toEqual({ text: "skipped: 1", code: 0 });
    expect(await work(io)).toMatchObject({ waiting: 0, deferred: 1 });
    expect((await work(io, "--retry")).save).toHaveLength(1);
  });

  it("says what stops being tracked when the memory changes", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", `gk-1@${ts}`);
    expect((await run(io, "allow", "--memory", "mem0")).text).toBe('Allowed: project knowledge goes to "mem0". 1 entries recorded as sent to "openviking" are no longer tracked.');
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
    await run(io, "done", `gk-1@${ts}`);
    expect((await run(io, "clear")).text).toBe("Clearing started: 1 entries to remove. archivist memory pending lists them.");
    expect(await work(io)).toMatchObject({ consent: "no", clearing: true, save: [], remove: [{ mark: "gk-1@removed" }] });
    await run(io, "done", "gk-1@removed");
    expect(await work(io)).toMatchObject({ clearing: false, remove: [] });
    expect((await run(io, "clear")).text).toBe("Nothing to clear: no entries are recorded as sent.");
  });

  it("still lists what a clear must remove in a project that switched carry-over off", async () => {
    const io = await withLedger(gotcha);
    await run(io, "allow", "--memory", "openviking");
    await run(io, "done", `gk-1@${ts}`);
    await io.write(".archivist/config.json", '{"memory":{"enabled":false}}');
    await run(io, "clear");
    expect(await work(io)).toMatchObject({ enabled: false, clearing: true, save: [], remove: [{ mark: "gk-1@removed" }] });
    expect((await run(io, "pending")).text).toContain("gk-1@removed");
    await run(io, "done", "gk-1@removed");
    expect(await work(io)).toMatchObject({ clearing: false, remove: [] });
  });

  it("refuses allow without a name and unknown subcommands", async () => {
    const io = memoryIo();
    expect(await run(io, "allow")).toEqual({ text: "allow needs --memory <name>: the memory as the agent sees it", code: 2 });
    expect((await run(io, "allow", "--memory", "  ")).code).toBe(2);
    expect((await run(io, "allow", "--memory")).code).toBe(2);
    expect(await run(io, "sync")).toEqual({
      text: "Usage: archivist memory [status|pending [--json] [--retry]|done <mark…>|skip <mark…>|allow --memory <name>|deny|none|clear]",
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

describe("git facts for memory", () => {
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { stdio: "ignore" });

  const inScratch = async (body: (dir: string) => Promise<void>) => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "archivist-seed-")));
    try {
      await body(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
  const repository = async (path: string) => {
    await mkdir(path, { recursive: true });
    git(path, "init", "-q");
    git(path, "commit", "-q", "--allow-empty", "-m", "start");
  };
  const allowedState = '{"v":1,"platforms":{"claude":{"consent":"yes","memory":"openviking","sent":{},"deferred":{}}}}';

  it("gives a project nested in a repository nothing from the repository's root", () =>
    inScratch(async (dir) => {
      const nested = join(dir, "packages/a");
      await repository(dir);
      await mkdir(join(dir, ".archivist/.local"), { recursive: true });
      await mkdir(join(nested, ".archivist"), { recursive: true });
      await writeFile(join(dir, MEMORY_STATE), allowedState);
      expect(await memorySeed(nested)()).toBeUndefined();
    }));

  it("gives a worktree of a bare repository nothing from the folder around it", () =>
    inScratch(async (dir) => {
      const bare = join(dir, "proj/.bare");
      const tree = join(dir, "proj/tree");
      await repository(join(dir, "source"));
      git(dir, "clone", "-q", "--bare", join(dir, "source"), bare);
      git(bare, "worktree", "add", "-q", tree);
      await mkdir(join(dir, "proj/.archivist/.local"), { recursive: true });
      await writeFile(join(dir, "proj", MEMORY_STATE), allowedState);
      expect(await memorySeed(tree)()).toBeUndefined();
    }));

  it("reads the main checkout's state from a worktree, and nothing from the main checkout itself", async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "archivist-seed-")));
    try {
      const main = join(dir, "main");
      const tree = join(dir, "tree");
      await mkdir(join(main, ".archivist/.local"), { recursive: true });
      git(dir, "init", "-q", main);
      git(main, "commit", "-q", "--allow-empty", "-m", "start");
      git(main, "worktree", "add", "-q", tree);
      await writeFile(join(main, MEMORY_STATE), '{"v":1,"platforms":{}}');
      expect(await memorySeed(tree)()).toBe('{"v":1,"platforms":{}}');
      expect(await memorySeed(main)()).toBeUndefined();
      expect(await memorySeed(dir)()).toBeUndefined();
      expect(originRemote(main)).toBeUndefined();
      git(main, "remote", "add", "origin", "https://example.com/team/app.git");
      expect(originRemote(tree)).toBe("https://example.com/team/app.git");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
