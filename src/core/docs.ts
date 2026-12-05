import { joinPath, type Io } from "./io.js";
import { isExcluded } from "./privacy.js";

export const PROJECT_DOCS = ["CLAUDE.md", ".claude/CLAUDE.md", "AGENTS.md", "GEMINI.md", "README.md", "CLAUDE.local.md"];

export const DOCS_DIR = "docs";

export const SKIPPED_DOC_DIRS = ["node_modules", "vendor", "build", "_build", "dist", "_site"];

export const DOCS_LIMITS = { fileChars: 100_000, totalChars: 300_000, depth: 6, listings: 200, reads: 500 };

const isMarkdown = (name: string): boolean => /\.(md|markdown)$/i.test(name);

const byName = (a: { name: string }, b: { name: string }): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

const readOrSkip = (io: Io, path: string): Promise<string | undefined> => io.read(path, DOCS_LIMITS.fileChars * 3).catch(() => undefined);

const README_LINK = /\]\((?:\.\/)?(docs\/(?:[\p{L}\p{N}][\p{L}\p{N}_.-]*\/)?[\p{L}\p{N}][\p{L}\p{N}_.-]*\.md)(?:#[^\s)]*)?\)/gu;

export const readProjectDocs = async (io: Io, excluded: string[]): Promise<string[]> => {
  const out: string[] = [];
  let total = 0;
  const priority = new Set<string>();
  for (const path of PROJECT_DOCS) {
    if (isExcluded(path, excluded)) continue;
    const text = (await readOrSkip(io, path))?.slice(0, Math.min(DOCS_LIMITS.fileChars, DOCS_LIMITS.totalChars - total));
    if (!text) continue;
    out.push(text);
    total += text.length;
    if (path === "README.md") {
      for (const match of text.matchAll(README_LINK)) {
        const guide = match[1]!;
        priority.add(guide);
        priority.add(guide.slice(0, guide.lastIndexOf("/")));
      }
    }
    if (total >= DOCS_LIMITS.totalChars) return out;
  }
  if (!(await io.list("", "dir").catch((): string[] => [])).includes(DOCS_DIR)) return out;
  const wholeFolders = excluded.filter((glob) => glob.endsWith("/**")).map((glob) => glob.slice(0, -3));
  const folders = [{ dir: DOCS_DIR, depth: 1 }];
  let listings = 0;
  let reads = 0;
  for (let next = folders.shift(); next; next = folders.shift()) {
    if (isExcluded(next.dir, wholeFolders)) continue;
    if (listings++ >= DOCS_LIMITS.listings) break;
    const dir = next.dir;
    const entries = (await io.entries(dir).catch(() => [])).sort((a, b) =>
      Number(priority.has(joinPath(dir, b.name))) - Number(priority.has(joinPath(dir, a.name))) || byName(a, b),
    );
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const path = joinPath(next.dir, entry.name);
      if (entry.dir) {
        if (next.depth < DOCS_LIMITS.depth && !SKIPPED_DOC_DIRS.includes(entry.name.toLowerCase())) folders.push({ dir: path, depth: next.depth + 1 });
        continue;
      }
      if (!isMarkdown(entry.name) || isExcluded(path, excluded)) continue;
      if (reads++ >= DOCS_LIMITS.reads) return out;
      const text = await readOrSkip(io, path);
      if (!text || text.length > DOCS_LIMITS.fileChars) continue;
      if (total + text.length > DOCS_LIMITS.totalChars) return out;
      out.push(text);
      total += text.length;
    }
  }
  return out;
};
