import { vi } from "vitest";
import { DEFAULT_CONFIG, type Config } from "../src/core/config.js";
import type { Io } from "../src/core/io.js";
import type { Entry, Segment, ToolEvent } from "../src/core/types.js";

/** In-memory Io. Directories are implied by files; `dirs` adds empty ones (left behind by an earlier version). */
export const memoryIo = (files: Record<string, string> = {}, dirs: string[] = []): Io & { files: Map<string, string>; dirs: Set<string> } => {
  const map = new Map(Object.entries(files));
  const empty = new Set(dirs);
  const under = (dir: string) => [...map.keys(), ...empty].filter((k) => k.startsWith(`${dir}/`));
  return {
    root: "/proj",
    files: map,
    dirs: empty,
    async read(p) {
      return map.get(p);
    },
    async write(p, t) {
      map.set(p, t);
    },
    async exists(p) {
      return map.has(p) || empty.has(p) || under(p).length > 0;
    },
    async list(dir, kind) {
      const prefix = dir ? dir + "/" : "";
      const paths = dir ? under(dir) : [...map.keys(), ...empty];
      const names = [...new Set(paths.map((path) => path.slice(prefix.length).split("/")[0]!))];
      return kind ? names.filter((name) => kind === "file" ? map.has(prefix + name) : !map.has(prefix + name)) : names;
    },
    async entries(dir) {
      const kinds = new Map<string, boolean>();
      for (const key of under(dir)) {
        const [name, ...rest] = key.slice(dir.length + 1).split("/");
        kinds.set(name!, kinds.get(name!) || rest.length > 0 || empty.has(key));
      }
      return [...kinds].map(([name, isDir]) => ({ name, dir: isDir }));
    },
    async remove(p) {
      map.delete(p);
    },
    async removeEmptyDir(p) {
      if (!under(p).length) empty.delete(p);
    },
  };
};

export const config = (over: Partial<Config["apply"]> = {}): Config => ({ ...DEFAULT_CONFIG, apply: { ...DEFAULT_CONFIG.apply, ...over } });

export const entry = (over: Partial<Entry> & Pick<Entry, "id" | "type" | "title" | "content">): Entry => ({
  evidence: [],
  status: "active",
  confidence: 0.9,
  source: "analyzer",
  created: "2026-10-01T00:00:00.000Z",
  updated: "2026-10-01T00:00:00.000Z",
  reinforced: 0,
  ...over,
});

export const segment = (tools: ToolEvent[], prompts = ["fix the export"]): Segment => ({
  id: "seg1",
  session: "sess-1234567890",
  startedAt: 0,
  prompts,
  answers: ["done"],
  turns: [{ turnId: "t1", durationMs: 60_000, usage: { input: 10, output: 2000, cacheRead: 500_000, cacheWrite: 3000 } }],
  tools,
  rulesLoaded: [],
});

export const fakeMod = (files: Record<string, string> = {}, git: (args: string[]) => string | undefined = () => undefined) => {
  const fs = new Map(Object.entries(files));
  const store = new Map<string, unknown>();
  const statuses: (string | undefined)[] = [];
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
    process: {
      run: async (argv: string[]) => {
        const answer = argv[0] === "git" ? git(argv.slice(3)) : "";
        return { exitCode: answer === undefined ? 1 : 0, stdout: answer ?? "", stderr: "" };
      },
    },
    ui: { status: (text?: string) => void statuses.push(text), toast: () => {} },
  };
  return { $, store, fs, statuses };
};

const MOD: string = "../src/adapters/claude/mod/register.js";

type ModHandler = ($: unknown, e: Record<string, unknown>, next: (e: never) => Promise<unknown>) => Promise<unknown>;

export const loadMod = async (files: Record<string, string> = {}, git?: (args: string[]) => string | undefined) => {
  vi.resetModules();
  const { register } = (await import(MOD)) as { register: (on: unknown) => void };
  const handlers = new Map<string, ModHandler>();
  register((name: string, a: unknown, b?: unknown) => {
    handlers.set(name, (typeof a === "function" ? a : b) as ModHandler);
    return { catch: () => {} };
  });
  const mod = fakeMod(files, git);
  const answered = async (e: { answer?: string }) => ({ text: e.answer ?? "" });
  const fire = (name: string, e: Record<string, unknown>, next: (e: never) => Promise<unknown> = answered) => handlers.get(name)!(mod.$, e, next);
  return { ...mod, fire };
};
