// The human side: review the analyzer's doubtful proposals, and record facts by hand.
import type { Config } from "./config.js";
import { PATHS, joinPath, type Io } from "./io.js";
import { commaList } from "./args.js";
import { appendLedger, loadState } from "./ledger.js";
import { withLock } from "./lock.js";
import { loadMetrics } from "./metrics.js";
import { redact } from "./privacy.js";
import { truncate } from "./text.js";
import { renderAll } from "./render.js";
import { ENTRY_TYPES, type Entry, type EntryPatch, type EntryType, type ProposedOp, type RecordSource } from "./types.js";
import { updateText, validateOps, type Outcome, type SkippedChanges } from "./validate.js";

export interface Proposal {
  /** 1-based, in the order `review` lists them; shifts as proposals are applied or skipped. */
  n: number;
  /** Stable: the file name without `.json`. Use it when acting on several proposals one by one. */
  id: string;
  /** When it was proposed. */
  ts: string;
  path: string;
  op: ProposedOp;
  reason: string | null;
  src?: RecordSource;
}

const SKIPPED = ".archivist/.local/skipped.jsonl";

export const listProposals = async (io: Io): Promise<Proposal[]> => {
  const names = (await io.list(PATHS.proposals)).filter((n) => n.endsWith(".json")).sort();
  const out: Proposal[] = [];
  for (const name of names) {
    const path = joinPath(PATHS.proposals, name);
    try {
      const p = JSON.parse((await io.read(path)) ?? "") as { ts?: string; op: ProposedOp; reason?: string | null; src?: RecordSource };
      out.push({ n: out.length + 1, id: name.replace(/\.json$/, ""), ts: p.ts ?? "", path, op: p.op, reason: p.reason ?? null, ...(p.src ? { src: p.src } : {}) });
    } catch {
      /* unreadable file: doctor reports it */
    }
  }
  return out;
};

export const describeOp = (op: ProposedOp): string => {
  if (op.op === "add") return `+ [${op.type}] ${op.title}: ${op.content}${op.rationale ? ` (why: ${op.rationale})` : ""}`;
  if (op.op === "update") return `~ ${op.id}: ${op.content ?? op.title ?? ""}`;
  if (op.op === "deprecate") return `− ${op.id}: ${op.reason}`;
  return `↑ ${op.id}`;
};

export const reviewText = (proposals: Proposal[]): string =>
  proposals.length
    ? [
        `${proposals.length} proposal(s) waiting for review:`,
        ...proposals.map((p) => `${p.n}. ${describeOp(p.op)}${p.reason ? `  — ${p.reason}` : ""}`),
        "",
        "apply <n|all> records a proposal as is; skip <n|all> drops it and keeps the idea from coming back.",
        "Or let the agent do it: /archivist:triage checks the technical ones in the code and asks you only about decisions and removals.",
        "Unreviewed proposals expire on their own; a fact that matters comes up again and a repeat records it.",
        `To edit before applying, change the op in its file under ${PATHS.proposals}/ and apply it.`,
      ].join("\n")
    : "No proposals waiting for review.";

/** Picks proposals by `n`, a list `1,3` or `all`. */
/** Picks proposals by number (`2`, `1,3`), by stable id, or `all`. */
export const pick = (proposals: Proposal[], which: string): Proposal[] => {
  if (which.trim() === "all") return proposals;
  const keys = new Set(which.split(/[\s,]+/).filter(Boolean));
  return proposals.filter((p) => keys.has(String(p.n)) || keys.has(p.id));
};

/** Who should decide: a decision or a removal is the user's call; a technical fact the agent can check in the code. */
export const needsHuman = (op: ProposedOp): boolean => op.op === "deprecate" || (op.op === "add" && (op.type === "decision" || Boolean(op.supersedes?.length)));

/** The queue as data, for the triage skill. */
export const reviewJson = (proposals: Proposal[]): string =>
  JSON.stringify(proposals.map((p) => ({ id: p.id, n: p.n, ts: p.ts, human: needsHuman(p.op), reason: p.reason, op: p.op })), null, 1);

/** The user's word is the confidence: what they approve or write is applied, past the auto thresholds. */
const asUser = (config: Config): Config => ({ ...config, apply: { autoConfidence: 0, autoTypes: [...ENTRY_TYPES] } });

const record = async (io: Io, config: Config, ops: ProposedOp[], now: string, src?: RecordSource): Promise<Outcome[]> => {
  const state = await loadState(io);
  const v = await validateOps({ ops, entries: state.entries, io, config: asUser(config), docs: [], now, source: "user", ...(src ? { src } : {}) });
  await appendLedger(io, v.records);
  await renderAll(io, (await loadState(io)).entries, config);
  return [...v.applied, ...v.rejected];
};

const stillWaiting = async (io: Io, chosen: Proposal[]): Promise<Proposal[]> => {
  const out: Proposal[] = [];
  for (const p of chosen) if (await io.exists(p.path)) out.push(p);
  return out;
};

export const applyProposals = async (io: Io, config: Config, chosen: Proposal[], now: string): Promise<Outcome[]> =>
  withLock(io, async () => {
    const outcomes: Outcome[] = [];
    for (const p of await stillWaiting(io, chosen)) {
      outcomes.push(...(await record(io, config, [{ ...p.op, confidence: 1 } as ProposedOp], now, p.src)));
      await io.remove?.(p.path);
    }
    return outcomes;
  });

interface SkippedRow {
  text: string;
  op?: "update" | "deprecate";
  id?: string;
}

const skippedRow = (op: ProposedOp, now: string) => {
  if (op.op === "add") return { ts: now, text: `${op.title} ${op.content}` };
  if (op.op === "update") return { ts: now, text: updateText(op), op: op.op, id: op.id };
  if (op.op === "deprecate") return { ts: now, text: describeOp(op), op: op.op, id: op.id };
  return { ts: now, text: describeOp(op) };
};

export const skipProposals = async (io: Io, chosen: Proposal[], now: string): Promise<number> =>
  withLock(io, async () => {
    const waiting = await stillWaiting(io, chosen);
    const prev = (await io.read(SKIPPED)) ?? "";
    const lines = waiting.map((p) => JSON.stringify(skippedRow(p.op, now)));
    if (lines.length) await io.write(SKIPPED, prev + lines.join("\n") + "\n");
    for (const p of waiting) await io.remove?.(p.path);
    return waiting.length;
  });

const loadSkippedRows = async (io: Io): Promise<SkippedRow[]> =>
  ((await io.read(SKIPPED)) ?? "")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        const row = JSON.parse(l) as SkippedRow | null;
        return row && typeof row === "object" ? [row] : [];
      } catch {
        return [];
      }
    });

export const loadSkipped = async (io: Io): Promise<string[]> =>
  (await loadSkippedRows(io)).filter((r) => !r.op).map((r) => String(r.text));

export const loadSkippedChanges = async (io: Io): Promise<SkippedChanges> => {
  const out: SkippedChanges = { update: new Map(), deprecate: new Set() };
  for (const r of await loadSkippedRows(io)) {
    if (!r.id) continue;
    if (r.op === "deprecate") out.deprecate.add(r.id);
    if (r.op === "update") out.update.set(r.id, [...(out.update.get(r.id) ?? []), String(r.text)]);
  }
  return out;
};

/** A fact recorded by hand (`archivist add`, the remember and decide skills). */
export const addEntry = async (
  io: Io,
  config: Config,
  fields: { type: EntryType; title: string; content: string; rationale?: string; paths?: string[]; evidence?: string[] },
  now: string,
): Promise<Outcome[]> =>
  withLock(io, () =>
    record(
      io,
      config,
      [
        {
          op: "add",
          type: fields.type,
          title: fields.title,
          content: fields.content,
          ...(fields.rationale ? { rationale: fields.rationale } : {}),
          ...(fields.paths?.length ? { scope: { paths: fields.paths } } : {}),
          ...(fields.evidence?.length ? { evidence: fields.evidence.map((file) => ({ file })) } : {}),
          confidence: 1,
        },
      ],
      now,
    ),
  );

export interface EntryEdit {
  title?: string;
  content?: string;
  rationale?: string;
  /** New scope; an empty list makes the entry apply everywhere again. */
  paths?: string[];
}

type Changed = { ok: true; entry: Entry; written: string[]; removed: string[] } | { ok: false; reason: string };

/** `--title`, `--content`, `--why`, `--paths` as an edit; a bare or empty `--paths` clears the scope. */
export const editFromOptions = (o: Record<string, string>): EntryEdit => ({
  ...(o.title ? { title: o.title } : {}),
  ...(o.content ? { content: o.content } : {}),
  ...(o.why ? { rationale: o.why } : {}),
  ...("paths" in o ? { paths: commaList(o.paths === "true" ? "" : o.paths) } : {}),
});

const activeEntry = async (io: Io, id: string): Promise<Entry | undefined> => {
  const e = (await loadState(io)).entries.get(id);
  return e && e.status === "active" ? e : undefined;
};

/** Fixes an entry in place: the ledger gets an update, the rule files are rendered again. */
export const editEntry = async (io: Io, config: Config, id: string, edit: EntryEdit, now: string): Promise<Changed> =>
  withLock<Changed>(io, async () => {
    const e = await activeEntry(io, id);
    if (!e) return { ok: false, reason: `no active entry ${id}` };
    const max = e.type === "procedure" ? 1500 : config.budgets.maxContentChars;
    const clean = (s: string, n: number) => redact(truncate(s.trim(), n)).text;
    const patch: EntryPatch = {};
    if (edit.title?.trim() && edit.title.trim() !== e.title) patch.title = clean(edit.title, 120);
    if (edit.content?.trim() && edit.content.trim() !== e.content) patch.content = clean(edit.content, max);
    if (edit.rationale?.trim() && edit.rationale.trim() !== e.rationale) patch.rationale = clean(edit.rationale, max);
    if (edit.paths && edit.paths.join("\n") !== (e.scope?.paths ?? []).join("\n")) patch.scope = { paths: edit.paths };
    if (!Object.keys(patch).length) return { ok: false, reason: "nothing to change" };
    await appendLedger(io, [{ v: 1, ts: now, op: "update", id, patch }]);
    const after = await loadState(io);
    const r = await renderAll(io, after.entries, config);
    return { ok: true, entry: after.entries.get(id)!, written: r.written, removed: r.removed };
  });

/** Retires an entry: it leaves the rule files and stays in the ledger with the reason. */
export const deprecateEntry = async (io: Io, config: Config, id: string, reason: string, now: string): Promise<Changed> =>
  withLock<Changed>(io, async () => {
    const e = await activeEntry(io, id);
    if (!e) return { ok: false, reason: `no active entry ${id}` };
    if (!reason.trim()) return { ok: false, reason: "say why: --reason" };
    await appendLedger(io, [{ v: 1, ts: now, op: "deprecate", id, reason: redact(reason.trim()).text }]);
    const after = await loadState(io);
    const r = await renderAll(io, after.entries, config);
    return { ok: true, entry: after.entries.get(id)!, written: r.written, removed: r.removed };
  });

/**
 * Drops proposals nobody reviewed within `expireDays` or `expireTasks` analysed tasks. They are not remembered as
 * skipped: a fact that matters comes up again, and a repeat applies it (promoteOnRepeat). So an ignored queue is safe.
 */
export const expireProposals = async (io: Io, config: Config, now: Date): Promise<Proposal[]> => {
  const tasks = (await loadMetrics(io)).filter((m) => m.source === "live").map((m) => m.ts);
  const gone: Proposal[] = [];
  for (const p of await listProposals(io)) {
    if (!p.ts) continue;
    const days = (now.getTime() - Date.parse(p.ts)) / 86_400_000;
    const later = tasks.filter((t) => t > p.ts).length;
    if (days < config.review.expireDays && later < config.review.expireTasks) continue;
    await io.remove?.(p.path);
    gone.push(p);
  }
  return gone;
};
