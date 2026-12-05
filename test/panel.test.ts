import { describe, expect, it } from "vitest";
import { panelSnapshot, startPanel } from "../src/cli/panel.js";
import { PATHS } from "../src/core/io.js";
import { appendLedger } from "../src/core/ledger.js";
import { ANALYSES } from "../src/core/metrics.js";
import { entry, memoryIo } from "./helpers.js";

describe("Archivist panel", () => {
  it("counts active records and reflects external queue changes without writing files", async () => {
    const io = memoryIo();
    const ts = new Date().toISOString();
    await appendLedger(io, [
      { v: 1, ts, op: "add", entry: entry({ id: "a", type: "gotcha", title: "Active", content: "Text" }) },
      { v: 1, ts, op: "add", entry: entry({ id: "b", type: "command", title: "Old", content: "Text", status: "deprecated" }) },
    ]);
    const before = new Map(io.files);
    expect((await panelSnapshot(io)).counts).toEqual({ entries: 1, review: 0 });
    expect(io.files).toEqual(before);
    const file = `${PATHS.proposals}/stable-id.json`;
    io.files.set(file, JSON.stringify({ ts, op: { op: "deprecate", id: "a", reason: "No longer relevant" } }));
    const state = await panelSnapshot(io);
    expect(state.counts).toEqual({ entries: 1, review: 1 });
    expect(state.proposals[0]).toMatchObject({ id: "stable-id", text: "− a: No longer relevant" });
    io.files.delete(file);
    expect((await panelSnapshot(io)).counts.review).toBe(0);
  });

  it("shows the background analysis of the target it serves", async () => {
    const io = memoryIo();
    io.target = "claude";
    expect((await panelSnapshot(io)).analysis).toEqual({ enabled: true, tasks: [] });
    io.files.set(ANALYSES, [
      { ts: "2026-10-20T10:00:00.000Z", segment: "s1", outcome: "done", applied: 2, proposals: 1, dropped: 0, tokens: 900 },
      { ts: "2026-10-21T10:00:00.000Z", segment: "s2", outcome: "skipped", applied: 0, proposals: 0, dropped: 0, tokens: 0 },
      { ts: "2026-10-19T10:00:00.000Z", segment: "s0", outcome: "done", applied: 0, proposals: 0, dropped: 0, tokens: 500, error: "curate: api-error" },
    ].map((r) => JSON.stringify(r)).join("\n") + "\n");
    const { tasks } = (await panelSnapshot(io)).analysis;
    expect(tasks.map((t) => [t.state, t.message])).toEqual([
      ["done", "Пропущено: простая задача"],
      ["done", "Последний анализ: записано 2, на ревью 1"],
      ["failed", "Анализ не удался: curate: api-error"],
    ]);
    expect(tasks[0]!.updatedAt).toBe(Date.parse("2026-10-21T10:00:00.000Z"));
    io.files.set(PATHS.config, JSON.stringify({ enabled: false }));
    expect((await panelSnapshot(io)).analysis.enabled).toBe(false);
    io.target = "codex";
    io.files.delete(PATHS.config);
    expect((await panelSnapshot(io)).analysis).toEqual({ enabled: false, tasks: [] });
  });

  it("serves live data only through the private read-only loopback routes", async () => {
    const io = memoryIo();
    const { server, url } = await startPanel(io);
    try {
      expect(server.address()).toMatchObject({ address: "127.0.0.1" });
      const page = await fetch(url);
      expect(await page.text()).toContain('lang="ru"');
      expect(page.headers.get("content-security-policy")).toContain("script-src 'sha256-");
      expect((await fetch(new URL("/state", url))).status).toBe(404);
      expect((await fetch(url + "state", { method: "POST" })).status).toBe(405);
      expect((await fetch(url + "../ledger.jsonl")).status).toBe(404);
      const first = await fetch(url + "state");
      expect(first.headers.get("cache-control")).toBe("no-store");
      expect(await first.json()).toMatchObject({ counts: { entries: 0, review: 0 } });
      io.files.set(`${PATHS.proposals}/new.json`, JSON.stringify({ op: { op: "reinforce", id: "a" } }));
      expect(await (await fetch(url + "state")).json()).toMatchObject({ counts: { entries: 0, review: 1 } });
      io.read = async () => { throw new Error("private failure details"); };
      const failed = await fetch(url + "state");
      expect(failed.status).toBe(503);
      expect(await failed.text()).not.toContain("private failure");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
