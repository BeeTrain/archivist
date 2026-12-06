import { loadConfig, type Config } from "./config.js";
import type { Io, Target } from "./io.js";
import { loadState } from "./ledger.js";
import { withLock } from "./lock.js";
import { findStale } from "./render.js";
import type { Entry, EntryType } from "./types.js";

const segment = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");

const localProject = (path: string): string => `local/${segment(path.replace(/\.git$/, "").split("/").filter(Boolean).at(-1) ?? "project") || "project"}`;

const hostAndPath = (remote: string): [string, string] | undefined => {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(remote)) {
    const url = new URL(remote);
    return url.hostname ? [url.hostname, url.pathname] : undefined;
  }
  const scp = remote.match(/^(?:[^@/]+@)?([^:/]+):(.+)$/);
  return scp ? [scp[1]!, scp[2]!] : undefined;
};

export const projectId = (remote: string | undefined, root: string): string => {
  const url = remote?.trim();
  const parts = url ? hostAndPath(url) : undefined;
  if (!parts) return localProject(url || root);
  const [host, path] = parts;
  return [host, ...path.replace(/\.git$/, "").split("/")]
    .map(segment)
    .filter(Boolean)
    .join("/");
};

const TYPE_LABEL: Record<EntryType, string> = { command: "Command", gotcha: "Gotcha", decision: "Decision", procedure: "Procedure" };

const signatureStart = (project: string, id: string): string => `Project: ${project} · Archivist ${id} ·`;

const signatureLine = (e: Entry, project: string): string =>
  `${signatureStart(project, e.id)} ${[...(e.adr ? [`ADR-${String(e.adr).padStart(4, "0")}`] : []), `updated ${e.updated}`].join(" · ")}`;

export const renderItem = (e: Entry, project: string): string => {
  const label = TYPE_LABEL[e.type];
  return [
    `# ${e.title}`,
    "",
    e.content.includes("\n") ? `${label}:\n${e.content}` : `${label}: ${e.content}`,
    ...(e.rationale ? [`Why: ${e.rationale}`] : []),
    ...(e.scope?.paths.length ? [`Where: ${e.scope.paths.join(", ")}`] : []),
    "",
    signatureLine(e, project),
    "",
  ].join("\n");
};

export type Consent = "unasked" | "yes" | "no" | "none";

export interface PlatformMemory {
  consent: Consent;
  memory?: string;
  sent: Record<string, string>;
  deferred: Record<string, string>;
  clearing?: boolean;
}

export const MEMORY_STATE = ".archivist/.local/agent-memory.json";
export const PORTION = 20;
export const REMOVED = "removed";

export type MemorySeed = () => Promise<string | undefined>;

export const freshMemory = (): PlatformMemory => ({ consent: "unasked", sent: {}, deferred: {} });

const CONSENTS: readonly Consent[] = ["unasked", "yes", "no", "none"];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const versionsOf = (v: unknown): Record<string, string> =>
  isRecord(v) ? Object.fromEntries(Object.entries(v).filter((pair): pair is [string, string] => typeof pair[1] === "string")) : {};

const readPlatform = (raw: unknown): PlatformMemory => {
  const block = isRecord(raw) ? raw : {};
  const memory = typeof block.memory === "string" && block.memory.trim() ? block.memory.trim() : undefined;
  const said = CONSENTS.find((c) => c === block.consent) ?? "unasked";
  return {
    consent: said === "yes" && !memory ? "unasked" : said,
    ...(memory ? { memory } : {}),
    sent: versionsOf(block.sent),
    deferred: versionsOf(block.deferred),
    ...(block.clearing === true ? { clearing: true } : {}),
  };
};

const rawPlatforms = (text: string | undefined): Record<string, unknown> => {
  try {
    const file: unknown = JSON.parse(text ?? "null");
    return isRecord(file) && isRecord(file.platforms) ? file.platforms : {};
  } catch {
    return {};
  }
};

export const mainCheckout = (worktrees: string | undefined): string | undefined => {
  const first = (worktrees ?? "").split(/\r?\n\r?\n/)[0]!.split(/\r?\n/);
  const path = first.find((line) => line.startsWith("worktree "))?.slice("worktree ".length);
  return path && !first.includes("bare") ? path : undefined;
};

const stateText = async (io: Io, seed?: MemorySeed): Promise<string | undefined> => (await io.read(MEMORY_STATE)) ?? (await seed?.());

const platformOf = (io: Io): Target => io.target ?? "claude";

export const loadMemoryPlatforms = async (io: Io, seed?: MemorySeed): Promise<Partial<Record<Target, PlatformMemory>>> =>
  Object.fromEntries(Object.entries(rawPlatforms(await stateText(io, seed))).map(([platform, block]) => [platform, readPlatform(block)]));

export const loadMemoryState = async (io: Io, seed?: MemorySeed): Promise<PlatformMemory> => readPlatform(rawPlatforms(await stateText(io, seed))[platformOf(io)]);

export const updateMemoryState = (io: Io, change: (state: PlatformMemory) => PlatformMemory, seed?: MemorySeed): Promise<PlatformMemory> =>
  withLock(io, async () => {
    const platforms = rawPlatforms(await stateText(io, seed));
    const next = change(readPlatform(platforms[platformOf(io)]));
    await io.write(MEMORY_STATE, JSON.stringify({ v: 1, platforms: { ...platforms, [platformOf(io)]: next } }, null, 1) + "\n");
    return next;
  });

export const memoryKey = (project: string, id: string): string => `archivist/${project}/${id}`;

export interface SaveItem {
  mark: string;
  key: string;
  signature: string;
  title: string;
  text: string;
}

export interface RemoveItem {
  mark: string;
  key: string;
  signature: string;
  title: string;
}

export interface Pending {
  consent: Consent;
  memory?: string;
  clearing: boolean;
  save: SaveItem[];
  remove: RemoveItem[];
  waiting: number;
  more: number;
  deferred: number;
}

const inOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const isSent = (state: PlatformMemory, id: string): boolean => Object.hasOwn(state.sent, id);

const tally = (entries: Map<string, Entry>, stale: Set<string>, state: PlatformMemory, retry = false): { save: Entry[]; remove: string[]; deferred: number } => {
  if (state.clearing) return { save: [], remove: Object.keys(state.sent).sort(inOrder), deferred: 0 };
  const held = (id: string, version: string): boolean => !retry && Object.hasOwn(state.deferred, id) && state.deferred[id] === version;
  const due = [...entries.values()].filter((e) => e.status === "active" && !stale.has(e.id) && !(isSent(state, e.id) && state.sent[e.id] === e.updated));
  const gone = Object.keys(state.sent).filter((id) => (entries.get(id)?.status ?? "active") !== "active");
  const save = due.filter((e) => !held(e.id, e.updated)).sort((a, b) => inOrder(a.updated, b.updated) || inOrder(a.id, b.id));
  const remove = gone.filter((id) => !held(id, REMOVED)).sort(inOrder);
  return { save, remove, deferred: due.length + gone.length - save.length - remove.length };
};

export const memoryCounts = (entries: Map<string, Entry>, stale: Set<string>, state: PlatformMemory): { inMemory: number; save: number; remove: number; deferred: number } => {
  const counted = tally(entries, stale, state);
  return { inMemory: Object.keys(state.sent).length, save: counted.save.length, remove: counted.remove.length, deferred: counted.deferred };
};

export const pendingOf = (args: { entries: Map<string, Entry>; stale: Set<string>; state: PlatformMemory; project: string; retry?: boolean; limit?: number }): Pending => {
  const { entries, state, project } = args;
  const limit = args.limit ?? PORTION;
  const counted = tally(entries, args.stale, state, args.retry);
  const allowed = state.consent === "yes";
  const remove = (allowed || state.clearing ? counted.remove : [])
    .slice(0, limit)
    .map((id) => ({ mark: `${id}@${REMOVED}`, key: memoryKey(project, id), signature: signatureStart(project, id), title: entries.get(id)?.title ?? id }));
  const save = (allowed ? counted.save : [])
    .slice(0, Math.max(0, limit - remove.length))
    .map((e) => ({ mark: `${e.id}@${e.updated}`, key: memoryKey(project, e.id), signature: signatureStart(project, e.id), title: e.title, text: renderItem(e, project) }));
  const waiting = counted.save.length + counted.remove.length;
  return {
    consent: state.consent,
    ...(state.memory ? { memory: state.memory } : {}),
    clearing: Boolean(state.clearing),
    save,
    remove,
    waiting,
    more: waiting - save.length - remove.length,
    deferred: counted.deferred,
  };
};

export const allowMemory = (state: PlatformMemory, memory: string): PlatformMemory => {
  const name = memory.trim();
  const same = !state.memory || state.memory.trim().toLowerCase() === name.toLowerCase();
  return { consent: "yes", memory: name, sent: same ? state.sent : {}, deferred: same ? state.deferred : {}, clearing: false };
};

export const denyMemory = (state: PlatformMemory): PlatformMemory => ({ ...state, consent: "no" });

export const noMemory = (state: PlatformMemory): PlatformMemory => ({ ...state, consent: "none" });

export const startClear = (state: PlatformMemory): PlatformMemory => ({ ...state, consent: "no", deferred: {}, clearing: Object.keys(state.sent).length > 0 });

const NOT_A_MARK = "not a mark from archivist memory pending";
const NOT_ALLOWED = "memory is not allowed here";
const CHANGED_SINCE = "changed since it was handed out";
const NOT_FOR_REMOVAL = "not waiting for removal";

export const settleMarks = (args: {
  state: PlatformMemory;
  entries: Map<string, Entry>;
  marks: string[];
  verb: "done" | "skip";
}): { state: PlatformMemory; accepted: string[]; rejected: { mark: string; reason: string }[] } => {
  const { state, entries, verb } = args;
  const sent = { ...state.sent };
  const deferred = { ...state.deferred };
  let clearing = Boolean(state.clearing);
  const accepted: string[] = [];
  const rejected: { mark: string; reason: string }[] = [];
  const refuse = (mark: string): string | undefined => {
    const at = mark.indexOf("@");
    const id = mark.slice(0, at);
    const version = mark.slice(at + 1);
    if (at < 1 || !version) return NOT_A_MARK;
    const entry = entries.get(id);
    if (version === REMOVED) {
      const retired = entry !== undefined && entry.status !== "active";
      if (!Object.hasOwn(sent, id) || !(clearing || retired)) return NOT_FOR_REMOVAL;
      if (verb === "done" || clearing) {
        delete sent[id];
        delete deferred[id];
      } else deferred[id] = REMOVED;
      if (!Object.keys(sent).length) clearing = false;
      return undefined;
    }
    if (state.consent !== "yes") return NOT_ALLOWED;
    if (entry?.status !== "active" || entry.updated !== version) return CHANGED_SINCE;
    if (verb === "done") {
      sent[id] = version;
      delete deferred[id];
    } else deferred[id] = version;
    return undefined;
  };
  for (const mark of args.marks) {
    const reason = refuse(mark);
    if (reason) rejected.push({ mark, reason });
    else accepted.push(mark);
  }
  return { state: { ...state, sent, deferred, clearing }, accepted, rejected };
};

export const memoryOff = (config: Config): string | undefined =>
  !config.enabled
    ? "Archivist is disabled for this project (enabled: false in .archivist/config.json)"
    : !config.memory.enabled
      ? "memory carry-over is off for this project (memory.enabled: false in .archivist/config.json)"
      : undefined;

export const reminderLine = (consent: Consent, waiting: number, at: "command" | "start"): string | undefined => {
  if (!waiting || consent === "no" || consent === "none" || (at === "start" && consent !== "yes")) return undefined;
  const what = waiting === 1 ? "1 entry is waiting. Run the Archivist memory skill to carry it" : `${waiting} entries are waiting. Run the Archivist memory skill to carry them`;
  return `Archivist memory: ${what} to the memory connected to this agent.`;
};

export const memoryWaiting = async (io: Io, seed?: MemorySeed): Promise<{ consent: Consent; waiting: number }> => {
  const state = await loadMemoryState(io, seed);
  if (state.consent === "no" || state.consent === "none" || memoryOff(await loadConfig(io))) return { consent: state.consent, waiting: 0 };
  const { entries } = await loadState(io);
  const counted = tally(entries, await findStale(io, entries), state);
  return { consent: state.consent, waiting: counted.save.length + counted.remove.length };
};

export const memoryReminder = async (io: Io, at: "command" | "start", seed?: MemorySeed): Promise<string | undefined> => {
  const { consent, waiting } = await memoryWaiting(io, seed);
  return reminderLine(consent, waiting, at);
};

const CONSENT_WORDS: Record<Consent, string> = { unasked: "not asked", yes: "yes", no: "no", none: "no memory connected" };

export const consentWord = (consent: Consent): string => CONSENT_WORDS[consent];

export const consentLine = (state: { consent: Consent; memory?: string }): string =>
  `Consent: ${consentWord(state.consent)}${state.consent === "yes" ? `, memory "${state.memory}"` : ""}`;

const earlierStores = async (io: Io): Promise<string[]> =>
  (await io.list(".archivist/.local")).flatMap((name) => name.match(/^memory-(.+)\.json$/)?.[1] ?? []).sort(inOrder);

export const memoryStatusText = async (args: { io: Io; project: string; seed?: MemorySeed }): Promise<string> => {
  const { io, project } = args;
  const state = await loadMemoryState(io, args.seed);
  const off = memoryOff(await loadConfig(io));
  const { entries } = await loadState(io);
  const counts = memoryCounts(entries, await findStale(io, entries), state);
  const refused = state.consent === "no" || state.consent === "none";
  const earlier = await earlierStores(io);
  return [
    off ? `Memory carry-over: off (${off})` : "Memory carry-over: on",
    `Platform: ${platformOf(io)} · keys ${memoryKey(project, "<id>")}`,
    consentLine(state),
    `In memory: ${counts.inMemory} · waiting: ${counts.save} · to remove: ${counts.remove} · deferred: ${counts.deferred}`,
    ...(state.clearing ? [`Clearing: ${counts.inMemory} left to remove. Run the Archivist memory skill with clear to continue.`] : []),
    ...(refused && counts.inMemory && !state.clearing ? [`${counts.inMemory} entries stay in "${state.memory ?? "memory"}": the Archivist memory skill with clear removes them.`] : []),
    ...(counts.deferred ? ["Deferred entries come back with: archivist memory pending --retry"] : []),
    ...(earlier.length ? [`Earlier versions of Archivist wrote entries to ${earlier.join(", ")} directly: they may still be there, and this version does not track them.`] : []),
  ].join("\n");
};
