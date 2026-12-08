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
    try {
      const url = new URL(remote);
      return url.hostname ? [url.hostname, url.pathname] : undefined;
    } catch { return undefined; }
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
interface RemovalReceipt { versions: string[]; conflicted?: true }
type Issued = Record<string, "pending" | "overlap" | "checked" | RemovalReceipt>;

export interface PlatformMemory {
  consent: Consent;
  memory?: string;
  project?: string;
  binding?: string;
  generation?: number;
  sent: Record<string, string>;
  deferred: Record<string, string>;
  uncertain?: Record<string, string[]>;
  issued?: Issued;
  clearing?: boolean;
  clearRequested?: boolean;
}

export const MEMORY_STATE = ".archivist/.local/agent-memory.json";
export const PORTION = 20;
export const REMOVED = "removed";

export const freshMemory = (): PlatformMemory => ({ consent: "unasked", sent: {}, deferred: {} });

const CONSENTS: readonly Consent[] = ["unasked", "yes", "no", "none"];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const versionsOf = (v: unknown): Record<string, string> =>
  isRecord(v) ? Object.fromEntries(Object.entries(v).filter((pair): pair is [string, string] => typeof pair[1] === "string")) : {};

const versionList = (value: unknown): value is string[] => Array.isArray(value) && value.every((version) => typeof version === "string");

const issuedOf = (v: Record<string, unknown>): Issued => Object.fromEntries(Object.entries(v).filter(
  (pair): pair is [string, Issued[string]] => pair[1] === "pending" || pair[1] === "overlap" || pair[1] === "checked" || (isRecord(pair[1]) && versionList(pair[1].versions)),
));

const readPlatform = (raw: unknown): PlatformMemory => {
  const block = isRecord(raw) ? raw : {};
  const memory = typeof block.memory === "string" && block.memory.trim() ? block.memory.trim() : undefined;
  const said = CONSENTS.find((c) => c === block.consent) ?? "unasked";
  return {
    consent: said === "yes" && !memory ? "unasked" : said,
    ...(memory ? { memory } : {}),
    ...(typeof block.project === "string" && block.project ? { project: block.project } : {}),
    ...(typeof block.binding === "string" && /^[a-z0-9-]+$/.test(block.binding) ? { binding: block.binding } : {}),
    ...(typeof block.generation === "number" && Number.isSafeInteger(block.generation) && block.generation >= 0 ? { generation: block.generation } : {}),
    sent: versionsOf(block.sent),
    deferred: versionsOf(block.deferred),
    ...(isRecord(block.uncertain) ? { uncertain: Object.fromEntries(Object.entries(block.uncertain).filter((pair): pair is [string, string[]] => versionList(pair[1]))) } : {}),
    ...(isRecord(block.issued) ? { issued: issuedOf(block.issued) } : {}),
    ...(block.clearing === true ? { clearing: true } : {}),
    ...(block.clearRequested === true ? { clearRequested: true } : {}),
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

const platformOf = (io: Io): Target => io.target ?? "claude";

export const loadMemoryPlatforms = async (io: Io): Promise<Partial<Record<Target, PlatformMemory>>> =>
  Object.fromEntries(Object.entries(rawPlatforms(await io.read(MEMORY_STATE))).map(([platform, block]) => [platform, readPlatform(block)]));

export const loadMemoryState = async (io: Io): Promise<PlatformMemory> => readPlatform(rawPlatforms(await io.read(MEMORY_STATE))[platformOf(io)]);

export const updateMemoryState = (io: Io, change: (state: PlatformMemory) => PlatformMemory | Promise<PlatformMemory>): Promise<PlatformMemory> =>
  withLock(io, async () => {
    const platforms = rawPlatforms(await io.read(MEMORY_STATE));
    const state = readPlatform(platforms[platformOf(io)]);
    const next = await change(state);
    if (next === state) return state;
    const text = JSON.stringify({ v: 1, platforms: { ...platforms, [platformOf(io)]: next } }, null, 1) + "\n";
    if (io.writeAtomic) await io.writeAtomic(MEMORY_STATE, text);
    else await io.write(MEMORY_STATE, text);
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
  versions: string[];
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

const inventory = (state: PlatformMemory): Map<string, Set<string>> => {
  const known = new Map(Object.entries(state.uncertain ?? {}).filter(([, versions]) => versions.length).map(([id, versions]) => [id, new Set(versions)]));
  const add = (id: string, version: string): void => {
    const versions = known.get(id) ?? new Set<string>();
    versions.add(version);
    known.set(id, versions);
  };
  for (const [id, version] of Object.entries(state.sent)) add(id, version);
  for (const [mark, status] of Object.entries(state.issued ?? {})) {
    const [id, version] = mark.split("@");
    if (id && version && version !== REMOVED && (status === "pending" || status === "overlap")) add(id, version);
  }
  return known;
};

export const trackedMemoryCount = (state: PlatformMemory): number => inventory(state).size;

const tally = (entries: Map<string, Entry>, stale: Set<string>, state: PlatformMemory, retry = false) => {
  const held = (id: string, version: string): boolean => !retry && Object.hasOwn(state.deferred, id) && state.deferred[id] === version;
  const due = state.clearing || state.clearRequested ? [] : [...entries.values()].filter((e) => e.status === "active" && !stale.has(e.id) && !(isSent(state, e.id) && state.sent[e.id] === e.updated));
  const known = inventory(state);
  const gone = [...known.keys()].filter((id) => state.clearing || (entries.get(id)?.status ?? "active") !== "active");
  const save = due.filter((e) => !held(e.id, e.updated)).sort((a, b) => inOrder(a.updated, b.updated) || inOrder(a.id, b.id));
  const remove = gone.filter((id) => !held(id, REMOVED)).sort(inOrder);
  return { save, remove, known, deferred: due.length + gone.length - save.length - remove.length };
};

export const memoryCounts = (entries: Map<string, Entry>, stale: Set<string>, state: PlatformMemory): { inMemory: number; save: number; remove: number; deferred: number } => {
  const counted = tally(entries, stale, state);
  return { inMemory: Object.keys(state.sent).length, save: counted.save.length, remove: counted.remove.length, deferred: counted.deferred };
};

const sameMemory = (stored: string | undefined, requested: string | undefined): boolean =>
  Boolean(stored && requested && stored.trim() === requested.trim());

const bindingOf = (state: PlatformMemory): string => state.binding ?? "legacy";

export const pendingOf = (args: { entries: Map<string, Entry>; stale: Set<string>; state: PlatformMemory; project: string; memory?: string; batch?: string; retry?: boolean; limit?: number }): Pending => {
  const { entries, state } = args;
  const project = state.project ?? args.project;
  const limit = args.limit ?? PORTION;
  const counted = tally(entries, args.stale, state, args.retry);
  const matched = sameMemory(state.memory, args.memory);
  const generation = `${bindingOf(state)}.${state.generation ?? 0}`;
  const markFor = (id: string, version: string): string => `${id}@${version}@${generation}${args.batch ? `@${args.batch}` : ""}`;
  const remove = (matched && (state.consent === "yes" || state.clearing) ? counted.remove : [])
    .slice(0, limit)
    .map((id) => ({ mark: markFor(id, REMOVED), key: memoryKey(project, id), signature: signatureStart(project, id), versions: [...counted.known.get(id)!].sort(inOrder) }));
  const save = (matched && state.consent === "yes" ? counted.save : [])
    .slice(0, Math.max(0, limit - remove.length))
    .map((e) => ({ mark: markFor(e.id, e.updated), key: memoryKey(project, e.id), signature: signatureStart(project, e.id), title: e.title, text: renderItem(e, project) }));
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

export const recordIssued = (state: PlatformMemory, work: Pending): PlatformMemory => {
  if (!work.save.length && !work.remove.length) return state;
  const issued = { ...state.issued };
  for (const { mark } of work.save) issued[mark] = "pending";
  for (const { mark, versions } of work.remove) issued[mark] = { versions };
  return { ...state, issued };
};

const nextGeneration = (state: PlatformMemory): number => (state.generation ?? 0) + 1;

export const allowMemory = (state: PlatformMemory, memory: string, project: string, newBinding: string): PlatformMemory => {
  const name = memory.trim();
  const same = sameMemory(state.memory, name);
  const keepProject = same && (state.consent === "yes" || trackedMemoryCount(state) > 0);
  const namespace = keepProject ? state.project ?? project : project;
  const reuse = same && (state.project ?? project) === namespace;
  const generation = reuse && state.consent === "yes" ? state.generation ?? 0 : nextGeneration(state);
  const binding = reuse ? state.binding ?? newBinding : newBinding;
  const kept = reuse ? { sent: state.sent, deferred: state.deferred, issued: state.issued, uncertain: state.uncertain } : { sent: {}, deferred: {} };
  return { consent: "yes", memory: name, project: namespace, binding, generation, clearing: false, ...kept };
};

export const denyMemory = (state: PlatformMemory): PlatformMemory => ({ ...state, consent: "no", generation: nextGeneration(state), clearing: false, clearRequested: false });

export const noMemory = (state: PlatformMemory): PlatformMemory => ({ ...denyMemory(state), consent: "none" });

export const startClear = (state: PlatformMemory): PlatformMemory => ({ ...denyMemory(state), deferred: {}, clearing: trackedMemoryCount(state) > 0, clearRequested: true });

const NOT_A_MARK = "not a mark from archivist memory pending";
const NOT_ALLOWED = "memory is not allowed here";
const CHANGED_SINCE = "changed since it was handed out";
const NOT_FOR_REMOVAL = "not waiting for removal";
const MEMORY_CHANGED = "memory or consent changed; get a fresh batch";
const EXTERNAL_CHANGE = "consent changed; recorded the completed external operation";
const NO_RECEIPT = "mark was not issued or has already been settled";
const CONFLICTED_REMOVAL = "a save overlapped this removal; check memory again";

export const settleMarks = (args: {
  state: PlatformMemory;
  entries: Map<string, Entry>;
  marks: string[];
  verb: "done" | "skip";
}): { state: PlatformMemory; accepted: string[]; rejected: { mark: string; reason: string }[] } => {
  const { state, entries, verb } = args;
  const sent = { ...state.sent };
  const deferred = { ...state.deferred };
  const issued = { ...state.issued };
  const uncertain = { ...state.uncertain };
  let clearing = Boolean(state.clearing);
  const accepted: string[] = [];
  const rejected: { mark: string; reason: string }[] = [];
  const rememberPossible = (id: string, version: string): void => {
    const versions = Object.hasOwn(uncertain, id) ? uncertain[id]! : [];
    uncertain[id] = [...new Set([...versions, version])];
  };
  const recordSave = (id: string, version: string, overlaps: boolean): void => {
    for (const [candidate, receipt] of Object.entries(issued)) {
      const [otherId, otherVersion] = candidate.split("@");
      if (otherId !== id) continue;
      if ((receipt === "pending" || receipt === "overlap") && otherVersion !== version) {
        issued[candidate] = "overlap";
        overlaps = true;
      }
      if (typeof receipt === "object" && receipt.versions.includes(version)) issued[candidate] = { ...receipt, conflicted: true };
    }
    if (overlaps) {
      if (Object.hasOwn(sent, id)) rememberPossible(id, sent[id]!);
      rememberPossible(id, version);
      delete sent[id];
    } else sent[id] = version;
    delete deferred[id];
    if (state.clearRequested) clearing = true;
  };
  const refuse = (mark: string): string | undefined => {
    const [id, version, generation, , extra] = mark.split("@");
    if (!id || !version || !generation || extra !== undefined) return NOT_A_MARK;
    const [binding, epoch, extraEpoch] = generation.split(".");
    if (!epoch || !/^\d+$/.test(epoch) || extraEpoch !== undefined) return NOT_A_MARK;
    const current = state.generation ?? 0;
    const actual = Number(epoch);
    if (binding !== bindingOf(state) || actual > current) return MEMORY_CHANGED;
    const late = actual < current;
    if (late && (verb === "skip" || !state.binding)) return MEMORY_CHANGED;
    if (!Object.hasOwn(issued, mark)) return NO_RECEIPT;
    const entry = entries.get(id);
    if (version === REMOVED) {
      const receipt = issued[mark];
      if (typeof receipt !== "object") return NO_RECEIPT;
      const { versions } = receipt;
      const retired = entry !== undefined && entry.status !== "active";
      if (!(clearing || retired || late) || !inventory({ ...state, sent, issued, uncertain }).has(id)) return NOT_FOR_REMOVAL;
      delete issued[mark];
      if (receipt.conflicted) {
        if (verb === "done" && !clearing && versions.includes(sent[id] ?? "")) {
          rememberPossible(id, sent[id]!);
          delete sent[id];
        }
        return CONFLICTED_REMOVAL;
      }
      if (verb === "done") {
        if (versions.includes(sent[id] ?? "")) delete sent[id];
        if (deferred[id] === REMOVED) delete deferred[id];
        const remaining = uncertain[id]?.filter((possible) => !versions.includes(possible));
        if (remaining?.length) uncertain[id] = remaining;
        else delete uncertain[id];
        for (const [candidate, receipt] of Object.entries(issued)) {
          const [candidateId, candidateVersion] = candidate.split("@");
          if (candidateId === id && (receipt === "pending" || receipt === "overlap") && candidateVersion && versions.includes(candidateVersion)) issued[candidate] = "checked";
        }
      } else deferred[id] = REMOVED;
      if (!inventory({ ...state, sent, issued, uncertain }).size) clearing = false;
      return late ? EXTERNAL_CHANGE : undefined;
    }
    if (!late && state.consent !== "yes") return NOT_ALLOWED;
    const overlaps = issued[mark] === "overlap";
    delete issued[mark];
    if (late || entry?.status !== "active" || entry.updated !== version) {
      if (verb === "done") {
        recordSave(id, version, overlaps || (Object.hasOwn(sent, id) && sent[id] !== version));
        if (late) return EXTERNAL_CHANGE;
      }
      return CHANGED_SINCE;
    }
    if (verb === "done") recordSave(id, version, overlaps);
    else if (sent[id] !== version) deferred[id] = version;
    return undefined;
  };
  for (const mark of args.marks) {
    const reason = refuse(mark);
    if (reason) rejected.push({ mark, reason });
    else accepted.push(mark);
  }
  return { state: { ...state, sent, deferred, issued, uncertain, clearing }, accepted, rejected };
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

export const memoryWaiting = async (io: Io): Promise<{ consent: Consent; waiting: number }> => {
  const state = await loadMemoryState(io);
  if (state.consent === "no" || state.consent === "none" || memoryOff(await loadConfig(io))) return { consent: state.consent, waiting: 0 };
  const { entries } = await loadState(io);
  const counted = tally(entries, await findStale(io, entries), state);
  return { consent: state.consent, waiting: counted.save.length + counted.remove.length };
};

export const memoryReminder = async (io: Io, at: "command" | "start"): Promise<string | undefined> => {
  const { consent, waiting } = await memoryWaiting(io);
  return reminderLine(consent, waiting, at);
};

const CONSENT_WORDS: Record<Consent, string> = { unasked: "not asked", yes: "yes", no: "no", none: "no memory connected" };

export const consentWord = (consent: Consent): string => CONSENT_WORDS[consent];

export const consentLine = (state: { consent: Consent; memory?: string }): string =>
  `Consent: ${consentWord(state.consent)}${state.consent === "yes" ? `, memory "${state.memory}"` : ""}`;

export const earlierMemoryStores = async (io: Io): Promise<string[]> =>
  (await io.list(".archivist/.local")).flatMap((name) => name.match(/^memory-(.+)\.json$/)?.[1] ?? []).sort(inOrder);

export const memoryStatusText = async (args: { io: Io; project: string }): Promise<string> => {
  const { io, project } = args;
  const state = await loadMemoryState(io);
  const off = memoryOff(await loadConfig(io));
  const { entries } = await loadState(io);
  const counts = memoryCounts(entries, await findStale(io, entries), state);
  const unconfirmed = trackedMemoryCount(state) - counts.inMemory;
  const refused = state.consent === "no" || state.consent === "none";
  const earlier = await earlierMemoryStores(io);
  return [
    off ? `Memory carry-over: off (${off})` : "Memory carry-over: on",
    `Platform: ${platformOf(io)} · keys ${memoryKey(state.project ?? project, "<id>")}`,
    consentLine(state),
    `In memory: ${counts.inMemory} · waiting: ${counts.save} · to remove: ${counts.remove} · deferred: ${counts.deferred}`,
    ...(unconfirmed ? [`Unconfirmed saves to check: ${unconfirmed}`] : []),
    ...(state.clearing ? [`Clearing: ${counts.inMemory + unconfirmed} left to remove. Run the Archivist memory skill with clear to continue.`] : []),
    ...(refused && (counts.inMemory || unconfirmed) && !state.clearing ? [`${counts.inMemory + unconfirmed} entries to check in "${state.memory ?? "memory"}": run the Archivist memory skill with clear.`] : []),
    ...(counts.deferred ? ["Deferred entries come back with: archivist memory pending --memory <name> --retry"] : []),
    ...(earlier.length ? [`Earlier versions of Archivist wrote entries to ${earlier.join(", ")} directly: they may still be there, and this version does not track them.`] : []),
  ].join("\n");
};
