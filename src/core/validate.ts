import type { Config } from "./config.js";
import type { Io } from "./io.js";
import { newId, nextAdr } from "./ledger.js";
import { isExcluded, redact } from "./privacy.js";
import { coverage, firstCode, jaccard, stemSimilarity, ticketRef, truncate } from "./text.js";
import { ENTRY_TYPES, type Entry, type EntrySource, type EntryType, type LedgerRecord, type ProposedOp, type RecordSource } from "./types.js";

export interface Outcome {
  op: ProposedOp;
  reason?: string;
  /** Entry the op created or touched. */
  id?: string;
  type?: EntryType;
  title?: string;
}

export interface Validated {
  records: LedgerRecord[];
  applied: Outcome[];
  proposals: Outcome[];
  rejected: Outcome[];
  /** Procedures seen for the first time: the caller remembers them for the next sighting. */
  firstSightings: string[];
  /** Ids of waiting proposals a repeat sighting just applied: the caller removes their files. */
  promoted: string[];
}

/** A workflow is longer than a fact: a few numbered steps. */
const PROCEDURE_CHARS = 1500;

/** Same type and this similar in words → it is the same fact: reinforce instead of adding. */
const DUP_ENTRY = 0.6;
/**
 * The same fact paraphrased: thresholds measured on real duplicates the analyzer let through (stem Jaccard
 * 0.36–0.45, overlap 0.56–0.83) against distinct entries of one project (Jaccard ≤ 0.40 only between two
 * different commands, which the command check below tells apart).
 */
const PARAPHRASE = { jaccard: 0.35, overlap: 0.55 };
/** This similar to a paragraph of existing docs → already documented, adding it only costs context. */
const DUP_DOC = 0.6;
/** This much of a fact's stems found in three consecutive lines of the docs → it is already written there. */
const DOC_COVERAGE = 0.6;

const IN_THE_NOTES = 0.5;
const NOT_IN_NOTES = "not in the task's notes";
const RETIREMENT_REVIEW = "retiring an entry requires review when external memory was shown";
const SKIPPED_BEFORE = "skipped in an earlier review";

const codeSpans = (text: string): string[] => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]!.replace(/\s+/g, " ").trim()).filter((c) => c.length >= 3);

const supportedBy = (text: string, source: string): boolean => {
  const flat = source.replace(/\s+/g, " ");
  return coverage(text, source) >= IN_THE_NOTES && codeSpans(text).every((code) => flat.includes(code));
};

/** Kinds that can state the same fact: a pitfall and a command often do; a decision or a workflow does not. */
const family = (t: EntryType): string => (t === "command" || t === "gotcha" ? "fact" : t);

/** The existing entry a new one repeats, if any: the same words, or the same fact in other words. */
const findDuplicate = (entries: Iterable<Entry>, type: EntryType, title: string, content: string): Entry | undefined => {
  const text = `${title} ${content}`;
  let best: { e: Entry; score: number } | undefined;
  for (const e of entries) {
    if (e.status !== "active" || family(e.type) !== family(type)) continue;
    const other = `${e.title} ${e.content}`;
    if (e.type === type && jaccard(other, text) >= DUP_ENTRY) return e;
    // Two commands that run different things are different facts, however alike their words.
    if (e.type === "command" && type === "command" && firstCode(e.content) && firstCode(content) && firstCode(e.content) !== firstCode(content)) continue;
    const s = stemSimilarity(other, text);
    if (s.jaccard >= PARAPHRASE.jaccard && s.overlap >= PARAPHRASE.overlap && (!best || s.jaccard > best.score)) best = { e, score: s.jaccard };
  }
  return best?.e;
};

export interface SkippedChanges {
  update: Map<string, string[]>;
  deprecate: Set<string>;
}

export const updateText = (op: { title?: string; content?: string; rationale?: string }): string =>
  [op.title, op.content, op.rationale].filter(Boolean).join(" ");

const sameChange = (a: string, b: string): boolean => codeSpans(a).join("\n") === codeSpans(b).join("\n") && jaccard(a, b) >= DUP_ENTRY;

const skippedEarlier = (op: ProposedOp, id: string, skipped: SkippedChanges | undefined): boolean => {
  if (op.op === "deprecate") return Boolean(skipped?.deprecate.has(id));
  if (op.op === "update") return Boolean(skipped?.update.get(id)?.some((text) => sameChange(text, updateText(op))));
  return false;
};

/** The same fact, in the same words or in other words. */
const sameFact = (a: string, b: string): boolean => {
  if (jaccard(a, b) >= DUP_ENTRY) return true;
  const s = stemSimilarity(a, b);
  return s.jaccard >= PARAPHRASE.jaccard && s.overlap >= PARAPHRASE.overlap;
};

/** Three-line windows of the docs: a fact is often stated over a table row and the note under it. */
const docWindows = (docs: string[]): string[] => {
  const lines = docs.flatMap((d) => d.split("\n")).map((l) => l.trim()).filter((l) => l.length > 20);
  return lines.map((_, i) => lines.slice(i, i + 3).join(" "));
};

const clamp01 = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

const docParagraphs = (docs: string[]): string[] =>
  docs.flatMap((d) => d.split(/\n\s*\n|\n(?=[-*] )/)).map((p) => p.trim()).filter((p) => p.length > 20);

export const validateOps = async (args: {
  ops: ProposedOp[];
  entries: Map<string, Entry>;
  io: Io;
  config: Config;
  /** Texts of docs the agent already gets (CLAUDE.md, AGENTS.md, README…), for dedupe. */
  docs: string[];
  now: string;
  src?: RecordSource;
  source?: EntrySource;
  /** Texts of proposals the user skipped: the same idea is not proposed again. */
  skipped?: string[];
  skippedChanges?: SkippedChanges;
  /** Procedures seen in earlier tasks but not proposed yet: a workflow becomes a skill only once it repeats. */
  procedureCandidates?: string[];
  /** Proposals still waiting for review: a repeat of one of them confirms it. */
  pending?: { id: string; op: ProposedOp }[];
  groundedIn?: string;
}): Promise<Validated> => {
  const { ops, entries, io, config, now, src } = args;
  const out: Validated = { records: [], applied: [], proposals: [], rejected: [], firstSightings: [], promoted: [] };
  const paragraphs = docParagraphs(args.docs);
  const windows = docWindows(args.docs);
  const taken = new Set(entries.keys());
  let adr = nextAdr(entries.values());
  const touched = new Set<string>();

  const active = (id: string): Entry | undefined => {
    const e = entries.get(id);
    return e && e.status === "active" ? e : undefined;
  };
  const route = (confidence: number, type: EntryType): "apply" | "propose" =>
    confidence >= config.apply.autoConfidence && config.apply.autoTypes.includes(type) ? "apply" : "propose";
  const grounding = args.groundedIn;
  const memoryWasShown = grounding !== undefined;
  const groundless = (text: string): boolean => memoryWasShown && !supportedBy(text, grounding);

  for (const raw of ops) {
    const op = raw as ProposedOp;
    if (!op || typeof op !== "object" || !("op" in op)) {
      out.rejected.push({ op, reason: "not an op" });
      continue;
    }

    if (op.op === "add") {
      if (!ENTRY_TYPES.includes(op.type)) {
        out.rejected.push({ op, reason: `unknown type ${String(op.type)}` });
        continue;
      }
      const t = redact(truncate(String(op.title ?? "").trim(), 120));
      const c = redact(truncate(String(op.content ?? "").trim(), op.type === "procedure" ? PROCEDURE_CHARS : config.budgets.maxContentChars));
      const r = op.rationale ? redact(truncate(String(op.rationale).trim(), config.budgets.maxContentChars)) : undefined;
      const title = t.text;
      const content = c.text;
      if (!title || !content) {
        out.rejected.push({ op, reason: "empty title or content" });
        continue;
      }
      let confidence = clamp01(op.confidence);
      const notes: string[] = [];
      if (t.count + c.count + (r?.count ?? 0)) {
        // A fact that needed a secret to state it is worth a human look before it lands in the repo.
        confidence = Math.min(confidence, config.apply.autoConfidence - 0.01);
        notes.push("secrets redacted");
      }
      const ticket = ticketRef(`${title} ${content} ${r?.text ?? ""}`);
      if (ticket) {
        // Tied to the task at hand, it goes stale with it: a person (or triage) keeps only the lasting part.
        confidence = Math.min(confidence, config.apply.autoConfidence - 0.01);
        notes.push(`tied to ticket ${ticket}`);
      }
      const unsupported = groundless(`${title} ${content} ${r?.text ?? ""}`);
      if (unsupported) {
        confidence = Math.min(confidence, config.apply.autoConfidence - 0.01);
        notes.push(NOT_IN_NOTES);
      }
      if ((args.skipped ?? []).some((s) => jaccard(s, `${title} ${content}`) >= DUP_ENTRY)) {
        out.rejected.push({ op, reason: SKIPPED_BEFORE });
        continue;
      }
      if (op.type === "procedure" && args.source !== "user") {
        // One task doing something is an anecdote; a skill is worth its line in every session only if it repeats.
        if (!(args.procedureCandidates ?? []).some((s) => jaccard(s, `${title} ${content}`) >= 0.4)) {
          out.firstSightings.push(`${title} ${content}`);
          out.rejected.push({ op, reason: "procedure seen once: waiting for a repeat" });
          continue;
        }
        confidence = Math.min(confidence, config.apply.autoConfidence - 0.01);
        notes.push("seen in an earlier task too");
      }

      const dup = findDuplicate(entries.values(), op.type, title, content);
      if (dup) {
        if (!touched.has(dup.id)) {
          touched.add(dup.id);
          out.records.push({ v: 1, ts: now, op: "reinforce", id: dup.id, src });
          out.applied.push({ op: { op: "reinforce", id: dup.id }, id: dup.id, type: dup.type, title: dup.title, reason: "duplicate of existing entry" });
        }
        continue;
      }
      const fact = `${title} ${content}`;
      const tiny = new Set(fact.match(/\S+/g) ?? []).size < 4;
      // A command whose every code span the docs already spell out is documented, whatever words surround it.
      // Every span counts, a lone path too: `/archivist log` in the README does not document where the store is.
      const codes = op.type === "command" ? codeSpans(content) : [];
      const codeInDocs = codes.some((c) => c.includes(" ")) && codes.every((c) => args.docs.some((d) => d.includes(c)));
      if (codeInDocs || paragraphs.some((p) => jaccard(p, fact) >= DUP_DOC) || (!tiny && windows.some((w) => coverage(fact, w) >= DOC_COVERAGE))) {
        out.rejected.push({ op, reason: "already in project docs" });
        continue;
      }

      const evidence = [];
      for (const ev of op.evidence ?? []) {
        if (!ev || typeof ev !== "object") continue;
        if (ev.file && isExcluded(ev.file, config.privacy.excludePaths)) continue;
        if (ev.file && !(await io.exists(ev.file))) {
          notes.push(`evidence file not found: ${ev.file}`);
          continue;
        }
        evidence.push({ ...(ev.file ? { file: ev.file } : {}), ...(ev.anchor ? { anchor: String(ev.anchor) } : {}) });
      }
      if ((op.evidence?.some((e) => e?.file) ?? false) && !evidence.some((e) => e.file)) confidence -= 0.3;
      if (op.type === "decision" && !op.rationale) {
        confidence = Math.min(confidence, config.apply.autoConfidence - 0.01);
        notes.push("decision without rationale");
      }
      const supersedes = (op.supersedes ?? []).filter((id) => active(id));
      if (supersedes.some((id) => args.skippedChanges?.deprecate.has(id))) {
        out.rejected.push({ op, reason: SKIPPED_BEFORE });
        continue;
      }
      const retirementNeedsReview = memoryWasShown && supersedes.length > 0;
      if (retirementNeedsReview) notes.push(RETIREMENT_REVIEW);

      const id = newId(op.type, taken);
      taken.add(id);
      const entry: Entry = {
        id,
        type: op.type,
        title,
        content,
        ...(r ? { rationale: r.text } : {}),
        ...(op.scope?.paths?.length ? { scope: { paths: op.scope.paths.map(String) } } : {}),
        evidence,
        status: "active",
        confidence: clamp01(confidence),
        source: args.source ?? "analyzer",
        created: now,
        updated: now,
        ...(op.type === "decision" ? { adr: adr } : {}),
        ...(supersedes.length ? { supersedes } : {}),
        ...(op.savings && (op.savings.toolCalls || op.savings.tokens) ? { savings: { toolCalls: Number(op.savings.toolCalls) || 0, tokens: Number(op.savings.tokens) || 0 } } : {}),
        reinforced: 0,
      };
      // Two independent sightings of a technical fact outweigh one confidence score: a fact proposed again while
      // its first proposal still waits is applied. Decisions, workflows and anything that needed a secret masked
      // keep waiting for a person.
      const autoApply = !retirementNeedsReview && route(entry.confidence, op.type) === "apply";
      const earlier =
        !autoApply && !retirementNeedsReview && config.review.promoteOnRepeat && family(op.type) === "fact" && !notes.includes("secrets redacted") && !ticket && !unsupported
          ? (args.pending ?? []).find((p) => p.op.op === "add" && family(p.op.type) === "fact" && !out.promoted.includes(p.id) && sameFact(`${p.op.title} ${p.op.content}`, `${title} ${content}`))
          : undefined;
      if (earlier) {
        entry.confidence = Math.max(entry.confidence, config.apply.autoConfidence);
        notes.push("proposed again in a later task");
        out.promoted.push(earlier.id);
      }
      const o: Outcome = { op, id, type: op.type, title, ...(notes.length ? { reason: notes.join("; ") } : {}) };
      if (earlier || autoApply) {
        if (op.type === "decision") adr++;
        out.records.push({ v: 1, ts: now, op: "add", entry, src });
        out.applied.push(o);
      } else {
        delete entry.adr;
        out.proposals.push({ ...o, op: { ...op, title, content } });
      }
      continue;
    }

    const target = "id" in op ? active(op.id) : undefined;
    if (!target) {
      out.rejected.push({ op, reason: `no active entry ${"id" in op ? op.id : "?"}` });
      continue;
    }
    if (touched.has(target.id)) continue;
    const base: Outcome = { op, id: target.id, type: target.type, title: target.title };
    if (skippedEarlier(op, target.id, args.skippedChanges)) {
      out.rejected.push({ ...base, reason: SKIPPED_BEFORE });
      continue;
    }

    touched.add(target.id);
    if (op.op === "reinforce") {
      out.records.push({ v: 1, ts: now, op: "reinforce", id: target.id, src });
      out.applied.push(base);
    } else if (op.op === "update") {
      const clean = (s: string, max: number) => redact(truncate(s.trim(), max)).text;
      const patch = {
        ...(op.title ? { title: clean(op.title, 120) } : {}),
        ...(op.content ? { content: clean(op.content, config.budgets.maxContentChars) } : {}),
        ...(op.rationale ? { rationale: clean(op.rationale, config.budgets.maxContentChars) } : {}),
      };
      if (!Object.keys(patch).length) {
        out.rejected.push({ ...base, reason: "empty update" });
      } else if (groundless(Object.values(patch).join(" "))) {
        out.proposals.push({ ...base, reason: NOT_IN_NOTES });
      } else if (route(clamp01(op.confidence), target.type) === "apply") {
        out.records.push({ v: 1, ts: now, op: "update", id: target.id, patch, src });
        out.applied.push(base);
      } else out.proposals.push(base);
    } else if (op.op === "deprecate") {
      // Removing knowledge is riskier than adding it: a higher bar for doing it unattended.
      if (memoryWasShown) {
        out.proposals.push({ ...base, reason: [op.reason, RETIREMENT_REVIEW].filter(Boolean).join("; ") });
      } else if (clamp01(op.confidence) >= Math.max(0.9, config.apply.autoConfidence) && config.apply.autoTypes.includes(target.type)) {
        out.records.push({ v: 1, ts: now, op: "deprecate", id: target.id, reason: String(op.reason ?? ""), src });
        out.applied.push({ ...base, reason: op.reason });
      } else out.proposals.push({ ...base, reason: op.reason });
    }
  }
  return out;
};
