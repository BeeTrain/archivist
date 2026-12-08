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

  it("requires consent in the current checkout even if the primary checkout has allowed syncing", async () => {
    const main = stateOf("/main", { consent: "yes", memory: "openviking", sent: {}, deferred: {} });
    const { fire } = await loadMod({ ...ledger, ...main });
    expect(await fire("classic.SessionStart", { source: "startup" }, others)).toEqual({ additionalContext: ["other"] });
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
