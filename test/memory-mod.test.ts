import { describe, expect, it } from "vitest";
import { PATHS } from "../src/core/io.js";
import { MEMORY_STATE } from "../src/core/memory.js";
import { entry, loadMod } from "./helpers.js";

const ts = "2026-10-23T10:00:00.000Z";
const gotcha = entry({ id: "gk-1", type: "gotcha", title: "Mod code has no Node types", content: "Typecheck it with `tsc -p tsconfig.mod.json`", created: ts, updated: ts });
const ledger = { [`/proj/${PATHS.ledger}`]: JSON.stringify({ v: 1, ts, op: "add", entry: gotcha }) + "\n" };
const stateOf = (root: string, block: object) => ({ [`${root}/${MEMORY_STATE}`]: JSON.stringify({ v: 1, platforms: { claude: block } }) });
const allowed = stateOf("/proj", { consent: "yes", memory: "openviking", sent: {}, deferred: {} });
const reminder = "Archivist memory: 1 entry is waiting. Run the Archivist memory skill to carry it to the memory connected to this agent.";
const others = async () => ({ additionalContext: ["other"] });
const gitIn =
  (top: string, main: string) =>
  (args: string[]): string | undefined =>
    args.includes("--show-toplevel")
      ? `${top}\n`
      : args.includes("--git-common-dir")
        ? `${main}/.git\n`
        : args[0] === "worktree"
          ? `worktree ${main}\nHEAD 1111111\nbranch refs/heads/main\n\nworktree ${top}\nHEAD 2222222\nbranch refs/heads/topic\n`
          : undefined;

describe("memory in the Claude Code mod", () => {
  it("adds the reminder to what the session start gives the agent", async () => {
    const { fire } = await loadMod({ ...ledger, ...allowed });
    expect(await fire("classic.SessionStart", { source: "startup" }, others)).toEqual({ additionalContext: ["other", reminder] });
  });

  it("adds nothing before the human said yes", async () => {
    const { fire } = await loadMod(ledger);
    expect(await fire("classic.SessionStart", { source: "startup" }, others)).toEqual({ additionalContext: ["other"] });
  });

  it("adds nothing in a project that switched Archivist off", async () => {
    const { fire } = await loadMod({ ...ledger, ...allowed, [`/proj/${PATHS.config}`]: '{"enabled":false}' });
    expect(await fire("classic.SessionStart", { source: "startup" }, async () => ({}))).toEqual({});
  });

  it("answers /archivist memory with the status and whose job the carrying is", async () => {
    const { fire } = await loadMod({ ...ledger, ...allowed });
    await fire("session.start", {});
    const { text } = (await fire("command.run", { args: "memory" })) as { text: string };
    expect(text).toContain("Platform: claude · keys archivist/local/proj/<id>");
    expect(text).toContain('Consent: yes, memory "openviking"');
    expect(text.split("\n").at(-1)).toBe("Carrying entries to memory is the agent's job: run the archivist:memory skill.");
  });

  it("takes the consent from the main checkout in a new worktree", async () => {
    const main = stateOf("/main", { consent: "yes", memory: "openviking", sent: { "gk-1": ts }, deferred: {} });
    const { fire } = await loadMod({ ...ledger, ...main }, gitIn("/proj", "/main"));
    await fire("session.start", {});
    const { text } = (await fire("command.run", { args: "memory" })) as { text: string };
    expect(text).toContain('Consent: yes, memory "openviking"');
    expect(text).toContain("In memory: 1 · waiting: 0");
  });

  it("takes nothing from the repository's root for a project nested in it", async () => {
    const outer = stateOf("/outer", { consent: "yes", memory: "openviking", sent: {}, deferred: {} });
    const { fire } = await loadMod({ ...ledger, ...outer }, gitIn("/outer", "/outer"));
    await fire("session.start", {});
    const { text } = (await fire("command.run", { args: "memory" })) as { text: string };
    expect(text).toContain("Consent: not asked");
  });

  it("asks git for the main checkout once", async () => {
    let asked = 0;
    const answers = gitIn("/proj", "/main");
    const { fire } = await loadMod(ledger, (args) => {
      asked += args[0] === "worktree" ? 1 : 0;
      return answers(args);
    });
    await fire("session.start", {});
    await fire("command.run", { args: "memory" });
    await fire("classic.SessionStart", { source: "startup" }, others);
    expect(asked).toBe(1);
  });

  it("draws the status line and answers on a machine where git cannot start", async () => {
    const { fire, statuses } = await loadMod(ledger, () => {
      throw new Error("spawn git ENOENT");
    });
    await fire("session.start", {});
    expect(statuses.at(-1)).toBe("📚 1 entries");
    expect(await fire("classic.SessionStart", { source: "startup" }, others)).toEqual({ additionalContext: ["other"] });
    const { text } = (await fire("command.run", { args: "memory" })) as { text: string };
    expect(text).toContain("Consent: not asked");
  });

  it("draws the status line when the main checkout cannot be read", async () => {
    const { fire, statuses, $ } = await loadMod(ledger, gitIn("/proj", "/main"));
    const exists = $.fs.exists;
    $.fs.exists = async (path: string) => {
      if (path.startsWith("/main")) throw new Error("outside the session");
      return exists(path);
    };
    await fire("session.start", {});
    expect(statuses.at(-1)).toBe("📚 1 entries");
  });

  it("counts what waits for memory in the status line", async () => {
    const { fire, statuses } = await loadMod({ ...ledger, ...allowed });
    await fire("session.start", {});
    expect(statuses.at(-1)).toBe("📚 1 entries · 1 for memory");
  });

  it("keeps the status line as it was without consent", async () => {
    const { fire, statuses } = await loadMod(ledger);
    await fire("session.start", {});
    expect(statuses.at(-1)).toBe("📚 1 entries");
  });
});
