// Segment → signals → (gate) → reflect → curate → validate → ledger → views → report.
import { mentionsExcluded } from "../core/capture.js";
import type { Config } from "../core/config.js";
import { PATHS, joinPath, type Io, type Llm } from "../core/io.js";
import { activeEntries, appendLedger, loadState, parseLedger } from "../core/ledger.js";
import { withLock } from "../core/lock.js";
import { factsForTask, type MemoryReader } from "../core/memory-search.js";
import { redact } from "../core/privacy.js";
import { readProjectDocs } from "../core/project-docs.js";
import { groupAreas, renderAll } from "../core/render.js";
import { appendAnalysis, appendMetrics, loadAnalyses, loadMetrics, toMetrics } from "../core/metrics.js";
import { commandsUsed, loadUsage, recordUse, saveUsage } from "../core/usage.js";
import { expireProposals, listProposals, loadSkipped, loadSkippedChanges } from "../core/review.js";
import { bm25, globToRegExp, truncate } from "../core/text.js";
import { addUsage, emptyUsage, weightedTokens, type Entry, type Message, type ProposedOp, type RecordSource, type Segment, type Usage } from "../core/types.js";
import { validateOps } from "../core/validate.js";
import { digestFromMessages, digestFromSegment, sliceTask } from "./digest.js";
import { parseCuratorReply } from "./parse.js";
import { CURATE_SYSTEM, curatePrompt, reflectPrompt } from "./prompts.js";
import { reportMarkdown, type Report } from "./report.js";
import { computeSignals, isTrivial, signalsText } from "./signals.js";

const TOP_K = 15;

export type AnalysisResult =
  | { kind: "skipped"; reason: string; usage: Usage }
  | { kind: "done"; report: Report; reportPath: string; usage: Usage };

const toUsage = (u: Partial<Usage> | undefined): Usage => addUsage(emptyUsage(), u ?? {});

const CANDIDATES = ".archivist/.local/procedure-candidates.jsonl";

const readLines = async (io: Io, path: string): Promise<string[]> => ((await io.read(path)) ?? "").split("\n").filter(Boolean);

const writeProposal = async (io: Io, ts: string, i: number, src: RecordSource, op: ProposedOp, reason?: string): Promise<string> => {
  const path = joinPath(PATHS.proposals, `${ts.replace(/[:.]/g, "-")}-${i}.json`);
  await io.write(path, JSON.stringify({ ts, src, op, reason: reason ?? null }, null, 2) + "\n");
  return path;
};

/** Entries the curator should see: scoped to edited files, plus BM25 over the task's words. Never the whole base. */
export const pickCandidates = (entries: Entry[], seg: Segment, edits: string[], k = TOP_K): Entry[] => {
  const scoped = entries.filter((e) => e.scope?.paths.some((g) => edits.some((f) => globToRegExp(g).test(f))));
  const query = [...seg.prompts, ...edits, ...seg.tools.map((t) => t.target ?? "")].join(" ");
  const ranked = bm25(entries.map((e) => `${e.title} ${e.content} ${e.scope?.paths.join(" ") ?? ""}`), query).map((r) => entries[r.index]!);
  const out: Entry[] = [];
  for (const e of [...scoped, ...ranked]) if (!out.includes(e) && out.length < k) out.push(e);
  return out;
};

const alreadyAnalysed = async (io: Io, segment: string): Promise<boolean> =>
  (await loadAnalyses(io)).some((a) => a.segment === segment) ||
  parseLedger((await io.read(PATHS.ledger)) ?? "").records.some((r) => r.src?.segment === segment) ||
  (await listProposals(io)).some((p) => p.src?.segment === segment);

export const analyzeSegment = async (args: {
  io: Io;
  llm: Llm;
  config: Config;
  segment: Segment;
  /** The session's messages, when the adapter can read them; else the journal is all there is. */
  messages?: Message[];
  /** Tokens in the live context: above `forkMaxContextTokens` the reflection costs more than it is worth. */
  contextTokens?: number;
  memory?: MemoryReader;
  reviewOnly?: boolean;
  shouldCommit?: () => Promise<boolean>;
  now: Date;
}): Promise<AnalysisResult> => {
  const { io, llm, config, segment, now } = args;
  const excluded = (text: string | undefined) => mentionsExcluded(text ?? "", config.privacy.excludePaths, io.root);
  const seg = {
    ...segment,
    tools: segment.tools.map((tool) => ({
      ...tool,
      target: excluded(tool.target) ? undefined : tool.target,
      error: excluded(tool.error) ? undefined : tool.error,
    })),
  };
  const ts = now.toISOString();
  const signals = computeSignals(seg);
  let usage = emptyUsage();

  const pre = await withLock(io, async () => {
    if (await alreadyAnalysed(io, seg.id)) {
      await renderAll(io, (await loadState(io)).entries, config);
      return undefined;
    }
    const state = await loadState(io);
    const active = activeEntries(state.entries);
    // Entries the task demonstrably met: rule files Claude Code loaded for it, and recorded commands it ran.
    const loaded = new Set(signals.rulesLoaded);
    const seen = [...groupAreas(active)].filter(([path]) => loaded.has(path)).flatMap(([, a]) => a.items.map((e) => e.id));
    const used = commandsUsed(active, seg.tools);
    // Every task is measured, trivial ones too: the metrics are what tells whether the knowledge pays off.
    if (!(await loadMetrics(io)).some((m) => m.segment === seg.id)) {
      await appendMetrics(io, { ...toMetrics(signals, ts, "live"), segment: seg.id });
      const counters = await loadUsage(io);
      recordUse(counters, { seen, used, feedback: [], known: new Set(active.map((e) => e.id)), ts });
      await saveUsage(io, counters);
    }
    const expired = await expireProposals(io, config, now);
    const trivial = isTrivial(signals, config);
    if (trivial) await appendAnalysis(io, { ts, segment: seg.id, outcome: "skipped", applied: 0, proposals: 0, dropped: 0, tokens: 0 });
    return { state, active, seen, used, expired, trivial };
  });
  if (!pre) return { kind: "skipped", reason: "already analysed", usage };
  if (pre.trivial) return { kind: "skipped", reason: "trivial task", usage };
  const { state, active, seen, used, expired } = pre;

  const candidates = pickCandidates(active, seg, signals.edits);
  // What the task met first, then what is relevant to it: the reflection is asked about these.
  const inPlay: Entry[] = [];
  for (const e of [...[...seen, ...used].map((id) => state.entries.get(id)!), ...candidates]) if (!inPlay.includes(e) && inPlay.length < 20) inPlay.push(e);

  // 1. Notes: the agent's own reflection over its cached context, or a digest for the cheap model.
  let notes = "";
  let notesKind: "reflection" | "digest" = "digest";
  let reflectUsage: Usage | undefined;
  let error: string | undefined;
  const tooBig = (args.contextTokens ?? 0) > config.analyzer.forkMaxContextTokens;
  if (config.analyzer.reflect === "fork" && llm.reflect && args.messages && !tooBig) {
    const r = await llm.reflect(reflectPrompt(seg.prompts[0], config.language, inPlay));
    reflectUsage = toUsage(r.usage);
    usage = addUsage(usage, reflectUsage);
    if (r.ok && r.text.trim()) {
      notes = r.text.trim();
      notesKind = "reflection";
    } else if (!r.ok) error = `reflect: ${r.reason}`;
  }
  if (!notes)
    notes = args.messages
      ? digestFromMessages(sliceTask(args.messages, seg.prompts[0]), undefined, { excluded: config.privacy.excludePaths, root: io.root })
      : digestFromSegment(seg);
  // Whatever the task touched may hold secrets: they never reach the curator, so never an entry.
  notes = redact(notes).text;
  if (args.reviewOnly && notes.length > 40000) notes = `${notes.slice(0, 16000)}\n…\n${notes.slice(-24000)}`;

  const remembered = await factsForTask(args.memory, { prompt: seg.prompts[0], edits: signals.edits, known: new Set(state.entries.keys()), startedAt: seg.startedAt });
  const note =
    [
      tooBig ? `reflect skipped: context ${args.contextTokens} tokens > ${config.analyzer.forkMaxContextTokens}` : "",
      expired.length ? `${expired.length} unreviewed proposals expired` : "",
      remembered.note ?? "",
    ]
      .filter(Boolean)
      .join("; ") || undefined;

  const measured = redact(signalsText(signals)).text;

  // 2. Curate: notes → ops against the relevant existing entries.
  const c = await llm.complete({
    system: CURATE_SYSTEM,
    prompt: curatePrompt({ notes, notesKind, signals: measured, candidates: inPlay, memoryFacts: remembered.facts, language: config.language }),
    maxTokens: 2500,
  });
  const curateUsage = toUsage(c.usage);
  usage = addUsage(usage, curateUsage);
  const reply = c.ok ? parseCuratorReply(c.text) : undefined;
  if (args.reviewOnly && (!c.ok || !reply)) throw new Error(c.ok ? "Invalid curator reply" : c.reason);
  if (!c.ok) error = [error, `curate: ${c.reason}`].filter(Boolean).join("; ");
  else if (!reply) error = [error, "curate: reply was not JSON"].filter(Boolean).join("; ");
  const docs = reply?.ops.some((op) => op.op === "add") ? await readProjectDocs(io, config.privacy.excludePaths) : [];

  // 3. Validate, apply, render.
  return withLock(io, async () => {
    if (args.shouldCommit && !(await args.shouldCommit())) return { kind: "skipped", reason: "task changed", usage };
    const state = await loadState(io);
    const known = new Set(activeEntries(state.entries).map((e) => e.id));
    const src = { segment: seg.id };
    const skippedChanges = await loadSkippedChanges(io);
    const v = await validateOps({
      ops: reply?.ops ?? [],
      entries: state.entries,
      io,
      config,
      docs,
      now: ts,
      src,
      skipped: await loadSkipped(io),
      skippedChanges,
      procedureCandidates: (await readLines(io, CANDIDATES)).map((l) => (JSON.parse(l) as { text: string }).text),
      pending: (await listProposals(io)).map((p) => ({ id: p.id, op: p.op })),
      groundedIn: remembered.facts.length ? [notes, measured, ...inPlay.map((e) => `${e.title} ${e.content}`)].join("\n") : undefined,
    });
    if (args.reviewOnly) {
      v.proposals.push(...v.applied.map((outcome) => ({ ...outcome, reason: outcome.reason ?? `${io.target ?? "adapter"}: review required` })));
      v.records.length = 0;
      v.applied.length = 0;
      v.promoted.length = 0;
    }
    // A repeat applied these: their proposals are settled.
    for (const p of (await listProposals(io)).filter((p) => v.promoted.includes(p.id))) await io.remove?.(p.path);
    await appendLedger(io, v.records);
    if (v.firstSightings.length)
      await io.write(CANDIDATES, ((await io.read(CANDIDATES)) ?? "") + v.firstSightings.map((text) => JSON.stringify({ ts, text })).join("\n") + "\n");
    const { written, removed } = await renderAll(io, (await loadState(io)).entries, config);
    written.push(...removed.map((r) => `${r} (removed)`));

    // 4. Self-correction: what the agent says helped or misled feeds the counters; a fact that keeps misleading
    // is put up for removal (a human decides: removing knowledge is the riskier edit).
    const reinforced = v.applied.filter((o) => o.op.op === "reinforce" && o.id).map((o) => o.id!);
    const counters = await loadUsage(io);
    const harmful = recordUse(counters, { seen: [], used: reinforced, feedback: reply?.feedback ?? [], known, ts });
    await saveUsage(io, counters);
    const proposals = [...v.proposals];
    const pending = new Set((await listProposals(io)).filter((p) => p.op.op === "deprecate").map((p) => ("id" in p.op ? p.op.id : "")));
    for (const id of harmful.filter((h) => !pending.has(h) && !skippedChanges.deprecate.has(h))) {
      const e = state.entries.get(id)!;
      const reason = `judged wrong in ${counters[id]!.harmful} tasks, helpful in ${counters[id]!.helpful}`;
      proposals.push({ op: { op: "deprecate", id, reason, confidence: 0.7 }, id, type: e.type, title: e.title, reason });
    }
    for (const [i, p] of proposals.entries()) written.push(await writeProposal(io, ts, i, src, p.op, p.reason));

    const report: Report = {
      ts,
      session: seg.session,
      segment: seg.id,
      title: truncate((seg.prompts[0] ?? "task").replace(/\s+/g, " "), 80),
      summary: reply?.summary ?? "",
      signals,
      applied: v.applied,
      proposals,
      rejected: v.rejected,
      written,
      analysis: {
        notesKind,
        ...(reflectUsage ? { reflect: reflectUsage } : {}),
        curate: curateUsage,
        ...(remembered.facts.length ? { memory: remembered.facts } : {}),
        ...(note ? { note } : {}),
        ...(error ? { error } : {}),
      },
    };
    const reportPath = joinPath(PATHS.reports, `${ts.replace(/[:.]/g, "-")}.md`);
    await io.write(reportPath, reportMarkdown(report));
    await appendAnalysis(io, {
      ts,
      segment: seg.id,
      outcome: "done",
      applied: v.applied.filter((o) => o.op.op !== "reinforce").length,
      proposals: proposals.length,
      dropped: v.rejected.length,
      tokens: weightedTokens(usage),
      ...(error ? { error } : {}),
    });
    return { kind: "done", report, reportPath, usage } satisfies AnalysisResult;
  });
};
