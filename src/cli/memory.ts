import { parseOptions } from "../core/args.js";
import { loadConfig } from "../core/config.js";
import type { Io, Target } from "../core/io.js";
import { loadState } from "../core/ledger.js";
import {
  allowMemory,
  consentLine,
  denyMemory,
  loadMemoryState,
  memoryKey,
  memoryOff,
  memoryStatusText,
  noMemory,
  pendingOf,
  settleMarks,
  startClear,
  updateMemoryState,
  type MemorySeed,
  type Pending,
  type PlatformMemory,
} from "../core/memory.js";
import { findStale } from "../core/render.js";

export interface MemoryDeps {
  project: () => Promise<string>;
  seed?: MemorySeed;
}

interface Answer {
  text: string;
  code: number;
}

const USAGE = "Usage: archivist memory [status|pending [--json] [--retry]|done <mark…>|skip <mark…>|allow --memory <name>|deny|none|clear]";

const itemLine = (item: { mark: string; key: string; title: string }): string => `  ${item.mark} ${item.key} — ${item.title}`;

const pendingText = (work: Pending): string =>
  [
    consentLine(work),
    ...(work.remove.length ? [`Remove (${work.remove.length}):`, ...work.remove.map(itemLine)] : []),
    ...(work.save.length ? [`Save (${work.save.length}):`, ...work.save.map(itemLine)] : []),
    `${work.more} more wait; ${work.deferred} deferred`,
  ].join("\n");

const pending = async (io: Io, opts: Record<string, string>, deps: MemoryDeps): Promise<string> => {
  const off = memoryOff(await loadConfig(io));
  const { entries } = await loadState(io);
  const found = pendingOf({
    entries,
    stale: await findStale(io, entries),
    state: await loadMemoryState(io, deps.seed),
    project: await deps.project(),
    retry: "retry" in opts,
  });
  const idle = off !== undefined && !found.clearing;
  const work: Pending = idle ? { ...found, save: [], remove: [], waiting: 0, more: 0 } : found;
  if ("json" in opts) return JSON.stringify({ enabled: !off, ...(off ? { reason: off } : {}), ...work }, null, 1);
  return idle ? off : pendingText(work);
};

const settle = async (io: Io, verb: "done" | "skip", marks: string[], deps: MemoryDeps): Promise<Answer> => {
  if (!marks.length) return { text: `${verb} needs the marks from archivist memory pending`, code: 2 };
  const { entries } = await loadState(io);
  let accepted: string[] = [];
  let rejected: { mark: string; reason: string }[] = [];
  await updateMemoryState(
    io,
    (state) => {
      const settled = settleMarks({ state, entries, marks, verb });
      accepted = settled.accepted;
      rejected = settled.rejected;
      return settled.state;
    },
    deps.seed,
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
    (state) => {
      const next = allowMemory(state, memory);
      dropped = Object.keys(state.sent).length - Object.keys(next.sent).length;
      earlier = state.memory;
      return next;
    },
    deps.seed,
  );
  const lost = dropped ? ` ${dropped} entries recorded as sent to "${earlier}" are no longer tracked.` : "";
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
  if (verb === "status") return { text: await memoryStatusText({ io, project: await deps.project(), seed: deps.seed }), code: 0 };
  if (verb === "pending") return { text: await pending(io, opts, deps), code: 0 };
  if (verb === "done" || verb === "skip") return settle(io, verb, words.slice(1), deps);
  if (verb === "allow") return allow(io, valueOf(args, "--memory"), deps);
  if (verb === "deny") {
    await updateMemoryState(io, denyMemory, deps.seed);
    return { text: "Recorded: project knowledge is not saved to the agent's memory.", code: 0 };
  }
  if (verb === "none") {
    await updateMemoryState(io, noMemory, deps.seed);
    return { text: "Recorded: no memory is connected to this agent.", code: 0 };
  }
  if (verb === "clear") {
    const left = Object.keys((await updateMemoryState(io, startClear, deps.seed)).sent).length;
    return { text: left ? `Clearing started: ${left} entries to remove. archivist memory pending lists them.` : "Nothing to clear: no entries are recorded as sent.", code: 0 };
  }
  return { text: USAGE, code: 2 };
};

export const leftInMemory = (platforms: Partial<Record<Target, PlatformMemory>>, project: string, purged: boolean): string[] =>
  Object.entries(platforms).flatMap(([platform, state]) => {
    const count = Object.keys(state.sent).length;
    if (!count) return [];
    const where = `${count} entries stay in "${state.memory ?? "memory"}" (${platform})`;
    return [
      purged
        ? `${where} and are no longer tracked: remove the items whose key starts with ${memoryKey(project, "")} there by hand.`
        : `${where}: the Archivist memory skill with clear removes them.`,
    ];
  });
