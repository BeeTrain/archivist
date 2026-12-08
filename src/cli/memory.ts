import { randomUUID } from "node:crypto";
import { parseOptions } from "../core/args.js";
import { loadConfig } from "../core/config.js";
import type { Io, Target } from "../core/io.js";
import { loadState } from "../core/ledger.js";
import {
  allowMemory,
  consentLine,
  denyMemory,
  MEMORY_STATE,
  loadMemoryState,
  memoryKey,
  memoryOff,
  memoryStatusText,
  noMemory,
  pendingOf,
  recordIssued,
  settleMarks,
  startClear,
  trackedMemoryCount,
  updateMemoryState,
  type Pending,
  type PlatformMemory,
} from "../core/memory.js";
import { findStale } from "../core/render.js";

export interface MemoryDeps {
  project: () => Promise<string>;
}

interface Answer {
  text: string;
  code: number;
}

const USAGE = "Usage: archivist memory [status|pending [--memory <name>] [--json] [--retry]|done <mark…>|skip <mark…>|allow --memory <name>|deny|none|clear]";

const itemLine = (item: { mark: string; key: string; title?: string }): string => `  ${item.mark} ${item.key}${item.title ? ` — ${item.title}` : ""}`;

const pendingText = (work: Pending): string =>
  [
    consentLine(work),
    ...(work.remove.length ? [`Remove (${work.remove.length}):`, ...work.remove.map(itemLine)] : []),
    ...(work.save.length ? [`Save (${work.save.length}):`, ...work.save.map(itemLine)] : []),
    `${work.more} more wait; ${work.deferred} deferred`,
  ].join("\n");

const inspectPending = async (io: Io, opts: Record<string, string>, memory: string | undefined, state: PlatformMemory, deps: MemoryDeps) => {
  const off = memoryOff(await loadConfig(io));
  const { entries } = await loadState(io);
  const found = pendingOf({
    entries,
    stale: await findStale(io, entries),
    state,
    project: await deps.project(),
    memory: off && !state.clearing ? undefined : memory,
    batch: memory ? randomUUID() : undefined,
    retry: "retry" in opts,
  });
  const idle = off !== undefined && !found.clearing;
  const work: Pending = idle ? { ...found, save: [], remove: [], waiting: 0, more: 0 } : found;
  const text = "json" in opts ? JSON.stringify({ enabled: !off, ...(off ? { reason: off } : {}), ...work }, null, 1) : idle ? off : pendingText(work);
  return { text, work };
};

const pending = async (io: Io, opts: Record<string, string>, memory: string | undefined, deps: MemoryDeps): Promise<string> => {
  if (!memory || !(await io.exists(MEMORY_STATE))) return (await inspectPending(io, opts, undefined, await loadMemoryState(io), deps)).text;
  let text = "";
  await updateMemoryState(io, async (state) => {
    const inspected = await inspectPending(io, opts, memory, state, deps);
    text = inspected.text;
    return recordIssued(state, inspected.work);
  });
  return text;
};

const settle = async (io: Io, verb: "done" | "skip", marks: string[]): Promise<Answer> => {
  if (!marks.length) return { text: `${verb} needs the marks from archivist memory pending`, code: 2 };
  let accepted: string[] = [];
  let rejected: { mark: string; reason: string }[] = [];
  await updateMemoryState(
    io,
    async (state) => {
      const { entries } = await loadState(io);
      const settled = settleMarks({ state, entries, marks, verb });
      accepted = settled.accepted;
      rejected = settled.rejected;
      return settled.state;
    },
  );
  return {
    text: [`${verb === "done" ? "done" : "skipped"}: ${accepted.length}`, ...rejected.map((r) => `  · ${r.mark}: ${r.reason}`)].join("\n"),
    code: accepted.length ? 0 : 1,
  };
};

const allow = async (io: Io, name: string | undefined, deps: MemoryDeps): Promise<Answer> => {
  const memory = name?.trim();
  if (!memory) return { text: "allow needs --memory <name>: the memory as the agent sees it", code: 2 };
  let dropped = 0;
  let earlier: string | undefined;
  await updateMemoryState(
    io,
    async (state) => {
      const next = allowMemory(state, memory, await deps.project(), randomUUID());
      dropped = trackedMemoryCount(state) - trackedMemoryCount(next);
      earlier = state.memory;
      return next;
    },
  );
  const lost = dropped ? ` ${dropped} entries recorded for "${earlier}" are no longer tracked.` : "";
  return { text: `Allowed: project knowledge goes to "${memory}".${lost}`, code: 0 };
};

const valueOf = (args: string[], flag: string): string | undefined => {
  const at = args.indexOf(flag);
  const value = at >= 0 ? args[at + 1] : undefined;
  return value?.startsWith("--") ? undefined : value;
};

export const memoryCommand = async (io: Io, args: string[], deps: MemoryDeps): Promise<Answer> => {
  const { words, opts } = parseOptions(args);
  const verb = words[0] ?? "status";
  if (verb === "status") return { text: await memoryStatusText({ io, project: await deps.project() }), code: 0 };
  if (verb === "pending") return { text: await pending(io, opts, valueOf(args, "--memory"), deps), code: 0 };
  if (verb === "done" || verb === "skip") return settle(io, verb, words.slice(1));
  if (verb === "allow") return allow(io, valueOf(args, "--memory"), deps);
  if (verb === "deny") {
    await updateMemoryState(io, denyMemory);
    return { text: "Recorded: project knowledge is not saved to the agent's memory.", code: 0 };
  }
  if (verb === "none") {
    await updateMemoryState(io, noMemory);
    return { text: "Recorded: no memory is connected to this agent.", code: 0 };
  }
  if (verb === "clear") {
    const state = await updateMemoryState(io, startClear);
    const left = trackedMemoryCount(state);
    return { text: left ? `Clearing started: ${left} entries to check in "${state.memory}". Use archivist memory pending --memory <name>.` : "Nothing to clear: no saved or issued entries are tracked.", code: 0 };
  }
  return { text: USAGE, code: 2 };
};

export const leftInMemory = (platforms: Partial<Record<Target, PlatformMemory>>, project: string, purged: boolean): string[] =>
  Object.entries(platforms).flatMap(([platform, state]) => {
    const count = trackedMemoryCount(state);
    if (!count) return [];
    const where = `${count} entries stay in "${state.memory ?? "memory"}" (${platform})`;
    return [
      purged
        ? `${where} and are no longer tracked: remove the items whose key starts with ${memoryKey(state.project ?? project, "")} there by hand.`
        : `${where}: the Archivist memory skill with clear removes them.`,
    ];
  });
