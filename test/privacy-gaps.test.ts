import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleHook } from "../src/adapters/antigravity/hooks.js";
import { handleMcpMessage } from "../src/adapters/antigravity/mcp.js";
import { hashId, readRegistry, registerWorkspace, resolveActiveWorkspace } from "../src/adapters/antigravity/registry.js";
import { uiRegisterProject, uiSnapshot } from "../src/adapters/antigravity/sidecar-api.js";
import { analyzeSegment } from "../src/analyzer/pipeline.js";
import { digestFromMessages } from "../src/analyzer/digest.js";
import { computeSignals, signalsText } from "../src/analyzer/signals.js";
import { PATHS, type Llm } from "../src/core/io.js";
import { config, memoryIo, segment } from "./helpers.js";

const fakeSecret = () => ["sk", "ant", "a1B2c3D4e5F6g7H8i9J0kLmN"].join("-");

const fakeMod = (files: Record<string, string>) => {
  const fs = new Map(Object.entries(files));
  const store = new Map<string, unknown>();
  const $ = {
    session: { root: async () => "/proj", id: async () => "sess-1", messages: async () => [] },
    command: { register: async () => {} },
    store: {
      get: async (k: string) => store.get(k),
      set: async (k: string, v: unknown) => void store.set(k, structuredClone(v)),
      delete: async (k: string) => void store.delete(k),
      keys: async () => [...store.keys()],
    },
    clock: { after: () => ({ cancel: () => {} }), sleep: async () => {} },
    fs: {
      exists: async (p: string) => fs.has(p) || [...fs.keys()].some((k) => k.startsWith(`${p}/`)),
      read: async (p: string) => fs.get(p),
      write: async (p: string, t: string) => void fs.set(p, t),
      list: async (p: string) => [...new Set([...fs.keys()].filter((k) => k.startsWith(`${p}/`)).map((k) => k.slice(p.length + 1).split("/")[0]!))].map((name) => ({ name })),
      stat: async () => ({ mtimeMs: Date.now() }),
    },
    process: { run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) },
    ui: { status: () => {}, toast: () => {} },
  };
  return { $, store };
};

const MOD = "../src/adapters/claude/mod/register.js";

const runTask = async (files: Record<string, string>) => {
  vi.resetModules();
  const { register } = (await import(MOD)) as { register: (on: unknown, options: unknown) => void };
  const handlers = new Map<string, (...a: unknown[]) => Promise<unknown>>();
  const on = (name: string, a: unknown, b?: unknown) => {
    handlers.set(name, (typeof a === "function" ? a : b) as (...a: unknown[]) => Promise<unknown>);
    return { catch: () => {} };
  };
  register(on, {});
  const { $, store } = fakeMod(files);
  const next = async (e: { answer?: string }) => ({ text: e.answer ?? "" });
  const fire = (name: string, e: Record<string, unknown>) => handlers.get(name)!($, e, next);
  await fire("session.start", {});
  await fire("turn.start", { turnId: "t1", text: "my private prompt" });
  await fire("classic.PostToolUse", { tool_name: "Read", tool_input: { file_path: "/proj/src/a.ts" } });
  await fire("turn.complete", { turnId: "t1", durationMs: 10, usage: {}, answer: "my private answer" });
  return store;
};

describe("Claude Code mod with the project disabled", () => {
  it("journals the task when enabled", async () => {
    const store = await runTask({});
    const segs = [...store.keys()].filter((k) => k.startsWith("archivist:seg:"));
    expect(segs).toHaveLength(1);
    expect(JSON.stringify(store.get(segs[0]!))).toContain("my private prompt");
  });

  it("writes nothing of the task to the plugin store", async () => {
    const store = await runTask({ [`/proj/${PATHS.config}`]: JSON.stringify({ enabled: false }) });
    expect([...store.keys()].filter((k) => k.startsWith("archivist:seg:"))).toEqual([]);
    expect(JSON.stringify([...store.values()])).not.toContain("my private");
  });
});

describe("Antigravity workspace registry", () => {
  let dir: string;
  let prev: string | undefined;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "archivist-privacy-"));
    prev = process.env.ARCHIVIST_ANTIGRAVITY_STATE;
    process.env.ARCHIVIST_ANTIGRAVITY_STATE = join(dir, "state.json");
  });

  afterEach(async () => {
    if (prev === undefined) delete process.env.ARCHIVIST_ANTIGRAVITY_STATE;
    else process.env.ARCHIVIST_ANTIGRAVITY_STATE = prev;
    await rm(dir, { recursive: true, force: true });
  });

  const enabledThenDisabled = async () => {
    const a = join(dir, "a");
    const b = join(dir, "b");
    await mkdir(join(a, ".archivist"), { recursive: true });
    await mkdir(join(b, ".archivist"), { recursive: true });
    await writeFile(join(b, PATHS.config), JSON.stringify({ enabled: false }));
    await handleHook({ hookEventName: "SessionStart", conversationId: "conv-a", workspacePaths: [a] });
    await handleHook({ hookEventName: "SessionStart", conversationId: "conv-b", workspacePaths: [b] });
    return { a, b };
  };

  it("opens the panel on a disabled workspace, not on the last enabled one", async () => {
    const { b } = await enabledThenDisabled();
    const res = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "archivist_panel", arguments: {} } });
    expect((res?.result as { structuredContent: { root: string | null } }).structuredContent.root).toBe(b);
  });

  it("registers a disabled workspace without any of its conversations", async () => {
    const { a, b } = await enabledThenDisabled();
    const reg = await readRegistry();
    expect(reg.lastRoot).toBe(b);
    expect(reg.projects.map((p) => p.root)).toEqual([b, a]);
    expect(Object.keys(reg.conversations)).toEqual([hashId("conv-a")]);
    expect(await readFile(join(dir, "state.json"), "utf8")).not.toContain("conv-");
  });

  it("stores conversation ids hashed and still resolves them", async () => {
    const root = join(dir, "proj");
    await mkdir(root, { recursive: true });
    await registerWorkspace(root, "conv-raw-id-42");
    const raw = await readFile(join(dir, "state.json"), "utf8");
    expect(raw).not.toContain("conv-raw-id-42");
    expect(Object.keys((await readRegistry()).conversations)).toEqual([expect.stringMatching(/^[a-f0-9]{32}$/)]);
    const other = join(dir, "other");
    await mkdir(other, { recursive: true });
    await registerWorkspace(other);
    expect((await resolveActiveWorkspace({ conversationId: "conv-raw-id-42" })).root).toBe(root);
  });

  it("keeps the panel lookup by conversation working", async () => {
    const root = join(dir, "panel");
    await mkdir(root, { recursive: true });
    await uiRegisterProject(root, "conv-panel");
    await registerWorkspace(join(dir));
    expect((await uiSnapshot({ conversationId: "conv-panel" })).root).toBe(root);
    expect(await readFile(join(dir, "state.json"), "utf8")).not.toContain("conv-panel");
  });

  it("drops unhashed conversation ids left by an earlier version", async () => {
    const root = join(dir, "proj");
    await mkdir(root, { recursive: true });
    const now = new Date().toISOString();
    await writeFile(join(dir, "state.json"), JSON.stringify({ v: 1, projects: [], conversations: { ["a".repeat(32)]: { root, updatedAt: now } } }));
    expect((await readRegistry()).conversations).toEqual({});
  });
});

describe("excludePaths in the Claude Code digest", () => {
  const messages = [
    { role: "user" as const, text: "fix the export" },
    {
      role: "assistant" as const,
      text: "looking",
      toolUses: [
        { tool: "Read", input: { file_path: "/proj/.env" } },
        { tool: "Read", input: { file_path: "/proj/config/secrets/db.yml" }, isError: true, text: "boom" },
        { tool: "Bash", input: { command: "cat .env.local" } },
        { tool: "Grep", input: { pattern: "password", path: "/proj/config/secrets" } },
        { tool: "Read", input: { file_path: "/proj/src/export.ts" } },
      ],
    },
  ];

  it("drops tool lines whose target is excluded", () => {
    const text = digestFromMessages(messages, 40_000, { excluded: config().privacy.excludePaths, root: "/proj" });
    expect(text).not.toContain(".env");
    expect(text).not.toContain("secrets");
    expect(text).toContain("Read(/proj/src/export.ts)");
  });

  it("does not reach the curator through the pipeline", async () => {
    const prompts: string[] = [];
    const llm: Llm = {
      async complete({ prompt }) {
        prompts.push(prompt);
        return { ok: true, text: '{"summary":"","ops":[]}', usage: {} };
      },
    };
    const io = memoryIo();
    io.root = "/proj";
    const seg = segment([
      { tool: "Edit", target: "src/export.ts", ok: true },
      { tool: "Bash", target: "npm test", ok: false, error: "x" },
      { tool: "Bash", target: 'cat "private notes/protected.md"', ok: false, error: "failed" },
      { tool: "Bash", target: "npm check", ok: false, error: "read /proj/.env.local" },
    ]);
    const cfg = config();
    cfg.privacy = { ...cfg.privacy, excludePaths: [...cfg.privacy.excludePaths, "private notes/**"] };
    await analyzeSegment({ io, llm, config: cfg, segment: seg, messages, now: new Date() });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("src/export.ts");
    expect(prompts[0]).not.toContain(".env");
    expect(prompts[0]).not.toContain("secrets/db.yml");
    expect(prompts[0]).not.toContain("protected.md");
  });

  it("masks a secret before the tool error is shortened", () => {
    const messages = [{ role: "assistant" as const, text: "", toolUses: [
      { tool: "Bash", input: { command: "npm test" }, isError: true, text: "x".repeat(187) + " " + fakeSecret() },
    ] }];
    expect(digestFromMessages(messages)).not.toContain("sk-ant-");
  });
});

describe("signals for the curator", () => {
  it("masks secrets in a follow-up prompt", () => {
    const secret = fakeSecret();
    const s = computeSignals(segment([], ["fix it", `no, wrong key, use ${secret} and API_KEY=hunter2hunter2`]));
    const text = signalsText(s);
    expect(text).toContain("user correction?:");
    expect(text).not.toContain(secret);
    expect(text).not.toContain("hunter2hunter2");
  });

  it("masks a secret that the 200-character cut would split", () => {
    const secret = fakeSecret();
    const prompt = `no, wrong: ${"x ".repeat(90)}${secret}`;
    const text = signalsText(computeSignals(segment([], ["fix it", prompt])));
    expect(text).toContain("user correction?:");
    expect(text).not.toMatch(/sk-ant-\w/);
  });
});
